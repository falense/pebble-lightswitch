#include <pebble.h>

// ---------------------------------------------------------------------------
// Lightswitch — Home Assistant entity controller for Pebble Time 2 (emery)
//
// One entity per page. The watch knows nothing about Home Assistant; the
// phone-side JS (src/pkjs) does all the talking and mirrors state here.
//
// Touch:   tap = toggle, horizontal drag = brightness, vertical swipe = page
//          (swipe up = next, like the Down button; swipe down = previous)
// Buttons: Up/Down = page, Select = toggle, long Select = brightness mode
//          (then Up/Down step, Select/Back leave)
// ---------------------------------------------------------------------------

#define MAX_ENTITIES 20
#define NAME_LEN 40
#define STATUS_LEN 48

// Brightness step for button adjust mode, in percent.
#define BRIGHTNESS_STEP 10
// Pixels of horizontal drag that span the full 0..100% range.
#define DRAG_RANGE_PX 160
// If the phone hasn't sent anything this long after launch, ask again.
#define REQUEST_RETRY_MS 3000
// How long a pending marker is shown before we give up on a reply.
#define PENDING_TIMEOUT_MS 6000
// Quit after this long without user input. An app left open keeps the touch
// sensor powered and the phone pushing updates; this is the single biggest
// battery saver.
#define IDLE_EXIT_MS 60000
// Haptic tick length. A full vibes_short_pulse() is many times longer.
#define TICK_MS 30
// Log every raw touch event (costly; only for diagnosing touch on hardware).
#define TOUCH_DEBUG 0

// Protocol (must match src/pkjs/index.js)
enum {
  CMD_REQUEST_ALL = 0,     // watch -> phone
  CMD_TOGGLE = 1,          // watch -> phone: INDEX
  CMD_SET_BRIGHTNESS = 2,  // watch -> phone: INDEX, BRIGHTNESS
  CMD_COUNT = 10,          // phone -> watch: COUNT
  CMD_ENTITIES = 11,       // phone -> watch: ENTITIES blob, see prv_apply_entities()
  CMD_ERROR = 12,          // phone -> watch: ERROR
};

typedef enum {
  DOMAIN_LIGHT = 0,
  DOMAIN_SWITCH,
  DOMAIN_INPUT_BOOLEAN,
  DOMAIN_SCENE,
  DOMAIN_SCRIPT,
  DOMAIN_FAN,
  DOMAIN_OTHER,
} Domain;

typedef enum {
  ENT_OFF = 0,
  ENT_ON = 1,
  ENT_UNKNOWN = 2,
} EntityState;

typedef struct {
  char name[NAME_LEN];
  uint8_t domain;
  uint8_t state;
  uint8_t brightness;  // 0..100
  bool has_brightness;
  bool loaded;
  bool pending;  // waiting for the phone to confirm an action
} Entity;

static Entity s_entities[MAX_ENTITIES];
static int s_count = 0;
static int s_index = 0;
static bool s_have_count = false;

// Brightness editing: shared by button adjust mode and touch drag.
static bool s_adjusting = false;  // button mode
static bool s_dragging = false;   // touch pan in progress
static int s_edit_brightness = 0;

static char s_status[STATUS_LEN];
static bool s_touch = false;

static Window *s_window;
static Layer *s_canvas;
static AppTimer *s_retry_timer;
static AppTimer *s_pending_timer;
static AppTimer *s_idle_timer;

static void prv_idle_exit(void *ctx) {
  s_idle_timer = NULL;
  window_stack_pop_all(true);  // last window gone -> app_event_loop returns
}

// Call on every user input. Incoming phone messages deliberately don't count,
// so a chatty Home Assistant can't keep the app alive forever.
static void prv_note_activity(void) {
  if (s_idle_timer) app_timer_reschedule(s_idle_timer, IDLE_EXIT_MS);
  else s_idle_timer = app_timer_register(IDLE_EXIT_MS, prv_idle_exit, NULL);
}

static void prv_tick(void) {
  static const uint32_t seg[] = { TICK_MS };
  vibes_enqueue_custom_pattern((VibePattern){ .durations = seg, .num_segments = 1 });
}

static void prv_redraw(void) {
  if (s_canvas) layer_mark_dirty(s_canvas);
}

static Entity *prv_current(void) {
  if (s_count == 0 || s_index < 0 || s_index >= s_count) return NULL;
  return &s_entities[s_index];
}

static bool prv_is_fire_and_forget(const Entity *e) {
  return e->domain == DOMAIN_SCENE || e->domain == DOMAIN_SCRIPT;
}

static int prv_clamp(int v, int lo, int hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

// ---------------------------------------------------------------------------
// Outgoing messages
// ---------------------------------------------------------------------------

static void prv_pending_timeout(void *ctx) {
  s_pending_timer = NULL;
  for (int i = 0; i < s_count; i++) s_entities[i].pending = false;
  prv_redraw();
}

static void prv_arm_pending_timeout(void) {
  if (s_pending_timer) app_timer_reschedule(s_pending_timer, PENDING_TIMEOUT_MS);
  else s_pending_timer = app_timer_register(PENDING_TIMEOUT_MS, prv_pending_timeout, NULL);
}

static bool prv_begin_send(DictionaryIterator **iter) {
  AppMessageResult r = app_message_outbox_begin(iter);
  if (r != APP_MSG_OK || !*iter) {
    snprintf(s_status, sizeof(s_status), "Phone busy, try again");
    prv_redraw();
    return false;
  }
  return true;
}

static void prv_send_request_all(void) {
  DictionaryIterator *iter;
  if (!prv_begin_send(&iter)) return;
  dict_write_uint8(iter, MESSAGE_KEY_CMD, CMD_REQUEST_ALL);
  app_message_outbox_send();
}

static void prv_send_toggle(int index) {
  Entity *e = &s_entities[index];
  DictionaryIterator *iter;
  if (!prv_begin_send(&iter)) return;
  dict_write_uint8(iter, MESSAGE_KEY_CMD, CMD_TOGGLE);
  dict_write_uint8(iter, MESSAGE_KEY_INDEX, index);
  app_message_outbox_send();
  e->pending = true;
  s_status[0] = '\0';
  prv_arm_pending_timeout();
  prv_tick();
  prv_redraw();
}

static void prv_send_brightness(int index, int pct) {
  Entity *e = &s_entities[index];
  DictionaryIterator *iter;
  if (!prv_begin_send(&iter)) return;
  dict_write_uint8(iter, MESSAGE_KEY_CMD, CMD_SET_BRIGHTNESS);
  dict_write_uint8(iter, MESSAGE_KEY_INDEX, index);
  dict_write_uint8(iter, MESSAGE_KEY_BRIGHTNESS, prv_clamp(pct, 0, 100));
  app_message_outbox_send();
  e->pending = true;
  s_status[0] = '\0';
  prv_arm_pending_timeout();
  prv_tick();
  prv_redraw();
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

static void prv_go_page(int delta) {
  if (s_count == 0) return;
  s_adjusting = false;
  s_index = (s_index + delta + s_count) % s_count;
  s_status[0] = '\0';
  prv_redraw();
}

static void prv_toggle_current(void) {
  Entity *e = prv_current();
  if (!e || !e->loaded) return;
  if (e->state == ENT_UNKNOWN && !prv_is_fire_and_forget(e)) {
    snprintf(s_status, sizeof(s_status), "Unavailable");
    prv_redraw();
    return;
  }
  prv_send_toggle(s_index);
}

static bool prv_can_adjust(const Entity *e) {
  return e && e->loaded && e->has_brightness && e->state != ENT_UNKNOWN;
}

static void prv_commit_brightness(void) {
  Entity *e = prv_current();
  if (!e) return;
  int target = prv_clamp(s_edit_brightness, 0, 100);
  int current = (e->state == ENT_ON) ? e->brightness : 0;
  if (target != current) {
    // Optimistic update so the page doesn't snap back while we wait.
    e->brightness = target;
    e->state = target > 0 ? ENT_ON : ENT_OFF;
    prv_send_brightness(s_index, target);
  }
}

// ---------------------------------------------------------------------------
// Buttons
// ---------------------------------------------------------------------------

static void prv_up_click(ClickRecognizerRef ref, void *ctx) {
  prv_note_activity();
  if (s_adjusting) {
    s_edit_brightness = prv_clamp(s_edit_brightness + BRIGHTNESS_STEP, 0, 100);
    prv_redraw();
  } else {
    prv_go_page(-1);
  }
}

static void prv_down_click(ClickRecognizerRef ref, void *ctx) {
  prv_note_activity();
  if (s_adjusting) {
    s_edit_brightness = prv_clamp(s_edit_brightness - BRIGHTNESS_STEP, 0, 100);
    prv_redraw();
  } else {
    prv_go_page(1);
  }
}

static void prv_select_click(ClickRecognizerRef ref, void *ctx) {
  prv_note_activity();
  if (s_adjusting) {
    s_adjusting = false;
    prv_commit_brightness();
    prv_redraw();
  } else {
    prv_toggle_current();
  }
}

static void prv_select_long(ClickRecognizerRef ref, void *ctx) {
  prv_note_activity();
  Entity *e = prv_current();
  if (!prv_can_adjust(e)) return;
  s_adjusting = true;
  s_edit_brightness = (e->state == ENT_ON) ? e->brightness : 0;
  s_status[0] = '\0';
  prv_tick();
  prv_redraw();
}

static void prv_back_click(ClickRecognizerRef ref, void *ctx) {
  prv_note_activity();
  if (s_adjusting) {
    s_adjusting = false;  // cancel, no commit
    prv_redraw();
  } else {
    window_stack_pop(true);
  }
}

static void prv_click_config(void *ctx) {
  window_single_repeating_click_subscribe(BUTTON_ID_UP, 150, prv_up_click);
  window_single_repeating_click_subscribe(BUTTON_ID_DOWN, 150, prv_down_click);
  window_single_click_subscribe(BUTTON_ID_SELECT, prv_select_click);
  window_long_click_subscribe(BUTTON_ID_SELECT, 400, prv_select_long, NULL);
  window_single_click_subscribe(BUTTON_ID_BACK, prv_back_click);
}

// ---------------------------------------------------------------------------
// Touch
//
// Gestures are detected here from the raw touch stream rather than via the
// SDK recognizers: subscribing to the touch service is what keeps the sensor
// powered for a third-party app, and doing our own detection keeps the
// arbitration between tap / vertical drag / horizontal swipe predictable.
// ---------------------------------------------------------------------------

// Movement below this (px) still counts as a tap.
#define TAP_SLOP_PX 12
// Longest press that still counts as a tap.
#define TAP_MAX_MS 600
// Vertical travel that turns the gesture into a page swipe.
#define SWIPE_PX 40

typedef enum {
  GESTURE_NONE,       // no finger down
  GESTURE_UNDECIDED,  // finger down, not yet moved enough to classify
  GESTURE_PAN,        // horizontal drag: brightness
  GESTURE_SWIPED,     // vertical swipe already handled; wait for liftoff
} GestureState;

static GestureState s_gesture = GESTURE_NONE;
static GPoint s_touch_start;
static uint64_t s_touch_start_ms;
static int s_pan_base;  // brightness at pan start

static uint64_t prv_now_ms(void) {
  time_t s;
  uint16_t ms;
  time_ms(&s, &ms);
  return (uint64_t)s * 1000 + ms;
}

static void prv_touch_tap(void) {
  if (s_adjusting) {
    s_adjusting = false;
    prv_commit_brightness();
    prv_redraw();
    return;
  }
  prv_toggle_current();
}

static void prv_touch_handler(const TouchEvent *ev, void *ctx) {
  Entity *e = prv_current();
#if TOUCH_DEBUG
  APP_LOG(APP_LOG_LEVEL_DEBUG, "touch type=%d x=%d y=%d nonnav=%d", ev->type, ev->x, ev->y,
          ev->non_navigational);
#endif

  switch (ev->type) {
    case TouchEvent_Touchdown:
      prv_note_activity();
      s_gesture = GESTURE_UNDECIDED;
      s_touch_start = GPoint(ev->x, ev->y);
      s_touch_start_ms = prv_now_ms();
      break;

    case TouchEvent_PositionUpdate: {
      if (s_gesture == GESTURE_NONE || s_gesture == GESTURE_SWIPED) break;
      int dx = ev->x - s_touch_start.x;
      int dy = ev->y - s_touch_start.y;
      int adx = dx < 0 ? -dx : dx;
      int ady = dy < 0 ? -dy : dy;

      if (s_gesture == GESTURE_UNDECIDED) {
        if (ady >= SWIPE_PX && ady > adx) {
          s_gesture = GESTURE_SWIPED;
          // Swipe up = next entity, matching the Down button (content scrolls up).
          prv_go_page(dy < 0 ? 1 : -1);
          break;
        }
        if (adx > TAP_SLOP_PX && adx > ady) {
          if (!prv_can_adjust(e)) {
            // Horizontal drag on something without a level: ignore the gesture.
            s_gesture = GESTURE_SWIPED;
            break;
          }
          s_gesture = GESTURE_PAN;
          s_dragging = true;
          s_adjusting = false;
          s_pan_base = (e->state == ENT_ON) ? e->brightness : 0;
          s_edit_brightness = s_pan_base;
          // Re-anchor so the level doesn't jump by the slop distance.
          s_touch_start.x = ev->x;
          prv_redraw();
        }
        break;
      }

      // GESTURE_PAN: dragging right (positive dx) brightens.
      s_edit_brightness = prv_clamp(s_pan_base + (dx * 100) / DRAG_RANGE_PX, 0, 100);
      prv_redraw();
      break;
    }

    case TouchEvent_Liftoff: {
      GestureState g = s_gesture;
      s_gesture = GESTURE_NONE;
      if (g == GESTURE_PAN) {
        s_dragging = false;
        prv_commit_brightness();
        prv_redraw();
      } else if (g == GESTURE_UNDECIDED) {
        int dx = ev->x - s_touch_start.x;
        int dy = ev->y - s_touch_start.y;
        int adx = dx < 0 ? -dx : dx;
        int ady = dy < 0 ? -dy : dy;
        uint64_t held = prv_now_ms() - s_touch_start_ms;
        if (adx <= TAP_SLOP_PX && ady <= TAP_SLOP_PX && held <= TAP_MAX_MS) {
          prv_touch_tap();
        }
      }
      break;
    }
  }
}

static void prv_setup_touch(Window *window) {
  // Opt in to touch for this app, but keep the system's swipe-to-button
  // bridge out of our window so gestures reach us untouched.
  app_touch_navigation_enable(true);
  window_set_touch_bridge_disabled(window, true);
  touch_service_subscribe(prv_touch_handler, NULL);
  s_touch = touch_service_is_enabled();
  APP_LOG(APP_LOG_LEVEL_INFO, "touch enabled: %d", s_touch);
}

// ---------------------------------------------------------------------------
// Incoming messages
// ---------------------------------------------------------------------------

static void prv_cancel_retry(void) {
  if (s_retry_timer) {
    app_timer_cancel(s_retry_timer);
    s_retry_timer = NULL;
  }
}

// Entity records packed back to back by the phone (see packEntity in
// src/pkjs/index.js): index, domain, state, brightness, flags, then the
// UTF-8 name terminated by NUL. Several entities per message means far fewer
// radio round trips than one message per entity.
static void prv_apply_entities(const uint8_t *p, uint16_t len) {
  uint16_t off = 0;
  while (off + 5 < len) {
    int i = p[off];
    uint8_t domain = p[off + 1], state = p[off + 2], brightness = p[off + 3], flags = p[off + 4];
    off += 5;
    uint16_t n = 0;
    while (off + n < len && p[off + n] != 0) n++;
    if (i < MAX_ENTITIES) {
      Entity *e = &s_entities[i];
      uint16_t copy = n < NAME_LEN - 1 ? n : NAME_LEN - 1;
      memcpy(e->name, p + off, copy);
      e->name[copy] = '\0';
      e->domain = domain;
      e->state = state;
      e->brightness = brightness;
      e->has_brightness = (flags & 1) != 0;
      e->loaded = true;
      e->pending = false;
      if (i >= s_count) s_count = i + 1;  // tolerate entities arriving before COUNT
    }
    off += n + 1;
  }
}

static void prv_inbox_received(DictionaryIterator *iter, void *ctx) {
  Tuple *cmd_t = dict_find(iter, MESSAGE_KEY_CMD);
  if (!cmd_t) return;
  prv_cancel_retry();

  switch (cmd_t->value->uint8) {
    case CMD_COUNT: {
      Tuple *t = dict_find(iter, MESSAGE_KEY_COUNT);
      int n = t ? t->value->uint8 : 0;
      s_count = prv_clamp(n, 0, MAX_ENTITIES);
      s_have_count = true;
      for (int i = 0; i < MAX_ENTITIES; i++) {
        s_entities[i].loaded = false;
        s_entities[i].pending = false;
      }
      if (s_index >= s_count) s_index = 0;
      s_adjusting = false;
      s_status[0] = '\0';
      break;
    }
    case CMD_ENTITIES: {
      Tuple *t = dict_find(iter, MESSAGE_KEY_ENTITIES);
      if (t) prv_apply_entities(t->value->data, t->length);
      break;
    }
    case CMD_ERROR: {
      Tuple *t = dict_find(iter, MESSAGE_KEY_ERROR);
      if (t) {
        strncpy(s_status, t->value->cstring, STATUS_LEN - 1);
        s_status[STATUS_LEN - 1] = '\0';
      }
      for (int i = 0; i < s_count; i++) s_entities[i].pending = false;
      break;
    }
    default:
      break;
  }
  prv_redraw();
}

static void prv_outbox_failed(DictionaryIterator *iter, AppMessageResult reason, void *ctx) {
  snprintf(s_status, sizeof(s_status), "Phone not reachable");
  for (int i = 0; i < s_count; i++) s_entities[i].pending = false;
  prv_redraw();
}

static void prv_retry_request(void *ctx) {
  s_retry_timer = NULL;
  if (!s_have_count) {
    prv_send_request_all();
    s_retry_timer = app_timer_register(REQUEST_RETRY_MS, prv_retry_request, NULL);
  }
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

static void prv_draw_centered(GContext *ctx, const char *text, GFont font, GRect box,
                              GColor color) {
  graphics_context_set_text_color(ctx, color);
  graphics_draw_text(ctx, text, font, box, GTextOverflowModeTrailingEllipsis,
                     GTextAlignmentCenter, NULL);
}

static void prv_canvas_update(Layer *layer, GContext *ctx) {
  GRect b = layer_get_bounds(layer);
  Entity *e = prv_current();

  bool editing = s_adjusting || s_dragging;
  bool on = e && e->loaded && e->state == ENT_ON;
  int level = 0;
  if (e && e->loaded) {
    if (editing) level = s_edit_brightness;
    else if (on) level = e->has_brightness ? e->brightness : 100;
  }
  if (editing) on = level > 0;

  // Background: white when off, chrome yellow filling from the left like a
  // slider according to brightness when on.
  graphics_context_set_fill_color(ctx, GColorWhite);
  graphics_fill_rect(ctx, b, 0, GCornerNone);
  if (on) {
    int fill_w = (b.size.w * level) / 100;
    GRect fill = GRect(0, 0, fill_w, b.size.h);
    graphics_context_set_fill_color(ctx, PBL_IF_COLOR_ELSE(GColorChromeYellow, GColorBlack));
    graphics_fill_rect(ctx, fill, 0, GCornerNone);
  }

  GColor fg = GColorBlack;

  if (!e) {
    const char *msg = s_have_count ? "No entities\nconfigured" : "Connecting\nto phone...";
    prv_draw_centered(ctx, msg, fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                      GRect(8, b.size.h / 2 - 34, b.size.w - 16, 70), fg);
    if (s_status[0]) {
      prv_draw_centered(ctx, s_status, fonts_get_system_font(FONT_KEY_GOTHIC_18),
                        GRect(6, b.size.h - 50, b.size.w - 12, 44), fg);
    }
    return;
  }

  // Entity name: up to two lines, word-wrapped, ellipsis if still too long.
  prv_draw_centered(ctx, e->loaded ? e->name : "...",
                    fonts_get_system_font(FONT_KEY_GOTHIC_24_BOLD),
                    GRect(6, 4, b.size.w - 12, 60), fg);

  // Big state
  char big[8];
  if (!e->loaded) {
    snprintf(big, sizeof(big), "...");
  } else if (prv_is_fire_and_forget(e)) {
    snprintf(big, sizeof(big), "RUN");
  } else if (e->state == ENT_UNKNOWN) {
    snprintf(big, sizeof(big), "N/A");
  } else if (editing || (on && e->has_brightness)) {
    snprintf(big, sizeof(big), "%d%%", level);
  } else {
    snprintf(big, sizeof(big), on ? "ON" : "OFF");
  }
  prv_draw_centered(ctx, big, fonts_get_system_font(FONT_KEY_LECO_42_NUMBERS),
                    GRect(0, b.size.h / 2 - 34, b.size.w, 50), fg);

  // Sub line: pending / editing / status hint
  const char *sub = NULL;
  if (s_status[0]) sub = s_status;
  else if (e->pending) sub = "Sending...";
  else if (s_adjusting) sub = "Up/Down adjust, Select set";
  else if (s_dragging) sub = "Release to set";
  else if (!e->loaded) sub = "Loading";
  if (sub) {
    prv_draw_centered(ctx, sub, fonts_get_system_font(FONT_KEY_GOTHIC_18),
                      GRect(6, b.size.h / 2 + 22, b.size.w - 12, 40), fg);
  }

  // Page dots down the right edge: the list runs vertically, like the
  // Up/Down buttons and vertical swipes that move through it.
  if (s_count > 1) {
    const int dot_r = 3, gap = 9;
    int total = (s_count - 1) * gap;
    int x = b.size.w - 8;
    int y0 = b.size.h / 2 - total / 2;
    for (int i = 0; i < s_count; i++) {
      GPoint p = GPoint(x, y0 + i * gap);
      graphics_context_set_fill_color(ctx, fg);
      graphics_context_set_stroke_color(ctx, fg);
      if (i == s_index) graphics_fill_circle(ctx, p, dot_r);
      else graphics_draw_circle(ctx, p, dot_r - 1);
    }
  }
}

// ---------------------------------------------------------------------------
// Window lifecycle
// ---------------------------------------------------------------------------

static void prv_window_load(Window *window) {
  Layer *root = window_get_root_layer(window);
  s_canvas = layer_create(layer_get_bounds(root));
  layer_set_update_proc(s_canvas, prv_canvas_update);
  layer_add_child(root, s_canvas);
  prv_setup_touch(window);
}

static void prv_window_unload(Window *window) {
  layer_destroy(s_canvas);
  s_canvas = NULL;
}

static void prv_init(void) {
  app_message_register_inbox_received(prv_inbox_received);
  app_message_register_outbox_failed(prv_outbox_failed);
  app_message_open(512, 64);

  s_window = window_create();
  window_set_click_config_provider(s_window, prv_click_config);
  window_set_window_handlers(s_window, (WindowHandlers){
    .load = prv_window_load,
    .unload = prv_window_unload,
  });
  window_stack_push(s_window, true);
  prv_note_activity();

  // The phone's 'ready' event normally kicks off the initial sync; this is a
  // safety net in case it fired before our inbox was open.
  s_retry_timer = app_timer_register(REQUEST_RETRY_MS, prv_retry_request, NULL);
}

static void prv_deinit(void) {
  touch_service_unsubscribe();
  prv_cancel_retry();
  if (s_pending_timer) app_timer_cancel(s_pending_timer);
  if (s_idle_timer) app_timer_cancel(s_idle_timer);
  window_destroy(s_window);
}

int main(void) {
  prv_init();
  app_event_loop();
  prv_deinit();
  return 0;
}
