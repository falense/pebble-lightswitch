'use strict';

// Phone side of Lightswitch. Owns the Home Assistant URL and token, talks to
// the HA REST API, and mirrors entity state to the watch over AppMessage.

var Clay = require('pebble-clay');
var buildConfig = require('./config');
var customFn = require('./custom');
var keys = require('message_keys');

// Clay is instantiated on demand in showConfiguration so the page can carry
// the current discovered-entity list (see discoverEntities).
function makeClay() {
  var discovery = loadDiscovery();
  var clay = new Clay(buildConfig(discovery), customFn, { autoHandleEvents: false });
  // With autoHandleEvents off Clay never fills in meta, so do it here. This is
  // what the page reads as clayConfig.meta.userData.
  clay.meta = {
    activeWatchInfo: Pebble.getActiveWatchInfo && Pebble.getActiveWatchInfo(),
    accountToken: Pebble.getAccountToken(),
    watchToken: Pebble.getWatchToken(),
    userData: { entities: discovery && discovery.entities ? discovery.entities : [] }
  };
  return clay;
}

// ---------------------------------------------------------------------------
// Protocol (must match src/c/main.c)
// ---------------------------------------------------------------------------
var CMD = {
  // watch -> phone
  REQUEST_ALL: 0,
  TOGGLE: 1,
  SET_BRIGHTNESS: 2,
  // phone -> watch
  COUNT: 10,
  ENTITIES: 11,
  ERROR: 12
};

var DOMAIN = {
  light: 0,
  switch: 1,
  input_boolean: 2,
  scene: 3,
  script: 4,
  fan: 5,
  other: 6
};

var STATE = { OFF: 0, ON: 1, UNKNOWN: 2 };

var MAX_ENTITIES = 20;
var NAME_MAX_BYTES = 39; // NAME_LEN - 1 on the watch, in UTF-8 bytes
var POLL_MS = 10000;
// Watch inbox is 512 bytes; leave room for the dictionary framing.
var BLOB_MAX_BYTES = 440;
// Entity updates arriving within this window are packed into one message.
var BATCH_DELAY_MS = 150;
var HTTP_TIMEOUT_MS = 8000;

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
var config = { url: '', token: '', entities: [] };

function loadConfig() {
  var settings = {};
  try {
    settings = JSON.parse(localStorage.getItem('clay-settings')) || {};
  } catch (e) {
    settings = {};
  }
  config.url = String(settings.HA_URL || '').trim().replace(/\/+$/, '');
  config.token = String(settings.HA_TOKEN || '').trim();
  config.entities = parseEntityList(String(settings.HA_ENTITIES || ''));
}

// The settings page stores the list as JSON: [{id, label?}, ...]. The
// legacy text format ("light.kitchen | Kitchen" per line) is still accepted
// so existing installs keep working. Returns [{id, label, domain}].
function parseEntityList(text) {
  var out = [];
  text = text.trim();
  if (text.charAt(0) === '[') {
    try {
      JSON.parse(text).forEach(function(r) {
        if (!r || !r.id || String(r.id).indexOf('.') < 0) return;
        var id = String(r.id);
        out.push({ id: id, label: String(r.label || '').trim(), domain: id.split('.')[0] });
      });
      return out.slice(0, MAX_ENTITIES);
    } catch (e) {
      console.log('Entity list JSON invalid, trying legacy format');
    }
  }
  text.split(/[\n,]+/).forEach(function(line) {
    line = line.trim();
    if (!line || line.charAt(0) === '#') return;
    var parts = line.split('|');
    var id = parts[0].trim();
    var label = parts.length > 1 ? parts.slice(1).join('|').trim() : '';
    if (id.indexOf('.') < 0) return;
    var domain = id.split('.')[0];
    out.push({ id: id, label: label, domain: domain });
  });
  return out.slice(0, MAX_ENTITIES);
}

function configIsComplete() {
  return config.url && config.token;
}

// ---------------------------------------------------------------------------
// Entity discovery. Pulls /api/states once, keeps the supported domains and
// caches {id, name} pairs for the config page's autocomplete. Runs on every
// app start and after every Save, so the list never goes stale for long.
// ---------------------------------------------------------------------------
var DISCOVERY_KEY = 'lightswitch-discovery';
var SUPPORTED_DOMAINS = ['light', 'switch', 'input_boolean', 'fan', 'scene', 'script'];

function loadDiscovery() {
  try {
    return JSON.parse(localStorage.getItem(DISCOVERY_KEY)) || null;
  } catch (e) {
    return null;
  }
}

function saveDiscovery(obj) {
  try {
    localStorage.setItem(DISCOVERY_KEY, JSON.stringify(obj));
  } catch (e) {
    console.log('Could not cache discovery: ' + e);
  }
}

function discoverEntities() {
  if (!configIsComplete()) return;
  haRequest('GET', '/api/states', null, function(err, states) {
    if (err) {
      var prev = loadDiscovery() || { entities: [] };
      prev.error = err;
      saveDiscovery(prev);
      console.log('Discovery failed: ' + err);
      return;
    }
    var found = [];
    (states || []).forEach(function(st) {
      var id = st && st.entity_id;
      if (!id) return;
      var domain = id.split('.')[0];
      if (SUPPORTED_DOMAINS.indexOf(domain) < 0) return;
      var name = (st.attributes && st.attributes.friendly_name) || id;
      found.push({ id: id, name: String(name) });
    });
    found.sort(function(a, b) {
      return a.name.toLowerCase() < b.name.toLowerCase() ? -1 : 1;
    });
    saveDiscovery({ entities: found, ts: Date.now() });
    console.log('Discovered ' + found.length + ' entities');
  });
}

// ---------------------------------------------------------------------------
// Outgoing message queue. AppMessage only carries one message at a time, so
// everything goes through here and is sent serially.
// ---------------------------------------------------------------------------
var queue = [];
var sending = false;

function enqueue(dict) {
  queue.push(dict);
  pump();
}

function pump() {
  if (sending || queue.length === 0) return;
  sending = true;
  var dict = queue.shift();
  var attempts = 0;
  function attempt() {
    attempts++;
    Pebble.sendAppMessage(
      dict,
      function() {
        sending = false;
        pump();
      },
      function(e) {
        if (attempts < 3) {
          setTimeout(attempt, 100 * attempts);
        } else {
          console.log('sendAppMessage failed: ' + JSON.stringify(e && e.data));
          sending = false;
          pump();
        }
      }
    );
  }
  attempt();
}

function sendError(text) {
  var d = {};
  d[keys.CMD] = CMD.ERROR;
  d[keys.ERROR] = String(text).slice(0, 47);
  enqueue(d);
}

function sendCount(n) {
  var d = {};
  d[keys.CMD] = CMD.COUNT;
  d[keys.COUNT] = n;
  enqueue(d);
}

// Entities are batched: several per AppMessage instead of one each, so the
// watch radio wakes a handful of times on launch rather than once per entity.
var pendingEntities = {};
var batchTimer = null;

function utf8Bytes(str, maxBytes) {
  var bytes = [];
  var encoded = unescape(encodeURIComponent(str));
  for (var i = 0; i < encoded.length; i++) bytes.push(encoded.charCodeAt(i));
  if (bytes.length > maxBytes) {
    bytes.length = maxBytes;
    // Don't cut a multi-byte sequence in half: drop trailing continuation
    // bytes and the lead byte that started them.
    while (bytes.length && (bytes[bytes.length - 1] & 0xC0) === 0x80) bytes.pop();
    if (bytes.length && bytes[bytes.length - 1] >= 0xC0) bytes.pop();
  }
  return bytes;
}

// Record layout (must match prv_apply_entities in src/c/main.c):
// index, domain, state, brightness, flags, name UTF-8 bytes, NUL.
function packEntity(index, ent) {
  var rec = [index & 0xff, ent.domainCode & 0xff, ent.state & 0xff, ent.brightness & 0xff,
             ent.hasBrightness ? 1 : 0];
  return rec.concat(utf8Bytes(ent.name, NAME_MAX_BYTES), [0]);
}

function flushEntities() {
  batchTimer = null;
  var indices = Object.keys(pendingEntities).map(Number).sort(function(a, b) { return a - b; });
  var blob = [];
  function ship() {
    if (!blob.length) return;
    var d = {};
    d[keys.CMD] = CMD.ENTITIES;
    d[keys.ENTITIES] = blob;
    enqueue(d);
    blob = [];
  }
  indices.forEach(function(i) {
    var rec = packEntity(i, pendingEntities[i]);
    if (blob.length + rec.length > BLOB_MAX_BYTES) ship();
    blob = blob.concat(rec);
  });
  ship();
  pendingEntities = {};
}

function sendEntity(index, ent) {
  pendingEntities[index] = ent;
  if (!batchTimer) batchTimer = setTimeout(flushEntities, BATCH_DELAY_MS);
}

// ---------------------------------------------------------------------------
// Home Assistant REST
// ---------------------------------------------------------------------------
function haRequest(method, path, body, cb) {
  var xhr = new XMLHttpRequest();
  xhr.open(method, config.url + path, true);
  xhr.setRequestHeader('Authorization', 'Bearer ' + config.token);
  xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.timeout = HTTP_TIMEOUT_MS;
  xhr.onload = function() {
    if (xhr.status >= 200 && xhr.status < 300) {
      var data = null;
      try {
        data = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch (e) {
        return cb('Bad JSON from HA');
      }
      cb(null, data);
    } else if (xhr.status === 401) {
      cb('Token rejected (401)');
    } else if (xhr.status === 404) {
      cb('Not found (404)');
    } else {
      cb('HTTP ' + xhr.status);
    }
  };
  xhr.onerror = function() {
    cb('Cannot reach HA');
  };
  xhr.ontimeout = function() {
    cb('HA timed out');
  };
  xhr.send(body ? JSON.stringify(body) : null);
}

// Cached view of each entity as last sent to the watch.
var cache = [];

function entityFromState(cfg, st) {
  var attrs = (st && st.attributes) || {};
  var name = cfg.label || attrs.friendly_name || cfg.id.split('.')[1];
  var state = STATE.UNKNOWN;
  if (st && st.state === 'on') state = STATE.ON;
  else if (st && st.state === 'off') state = STATE.OFF;
  else if (st && (cfg.domain === 'scene' || cfg.domain === 'script')) state = STATE.OFF;

  var hasBrightness = false;
  var brightness = 0;
  if (cfg.domain === 'light') {
    var modes = attrs.supported_color_modes || [];
    hasBrightness = modes.length > 0 && !(modes.length === 1 && modes[0] === 'onoff');
    if (typeof attrs.brightness === 'number') {
      brightness = Math.round((attrs.brightness * 100) / 255);
    }
  } else if (cfg.domain === 'fan') {
    hasBrightness = typeof attrs.percentage === 'number' || attrs.percentage === null;
    if (typeof attrs.percentage === 'number') brightness = attrs.percentage;
  }
  if (state !== STATE.ON) brightness = 0;

  return {
    id: cfg.id,
    name: String(name),
    domainCode: DOMAIN.hasOwnProperty(cfg.domain) ? DOMAIN[cfg.domain] : DOMAIN.other,
    state: state,
    brightness: brightness,
    hasBrightness: hasBrightness
  };
}

function sameEntity(a, b) {
  return (
    a && b &&
    a.name === b.name &&
    a.state === b.state &&
    a.brightness === b.brightness &&
    a.hasBrightness === b.hasBrightness &&
    a.domainCode === b.domainCode
  );
}

function fetchEntity(index, force, done) {
  var cfg = config.entities[index];
  haRequest('GET', '/api/states/' + encodeURIComponent(cfg.id), null, function(err, st) {
    var ent;
    if (err) {
      console.log(cfg.id + ': ' + err);
      ent = entityFromState(cfg, null);
      if (err !== 'Not found (404)') {
        // Connection-level problems are worth telling the user about.
        if (index === 0 || force) sendError(err);
      }
    } else {
      ent = entityFromState(cfg, st);
    }
    if (force || !sameEntity(cache[index], ent)) {
      cache[index] = ent;
      sendEntity(index, ent);
    }
    if (done) done();
  });
}

function fetchAll(force) {
  if (!configIsComplete()) {
    if (force) {
      sendCount(0);
      sendError('Set URL and token in the phone app');
    }
    return;
  }
  if (force) {
    cache = [];
    sendCount(config.entities.length);
  }
  if (config.entities.length === 0) {
    if (force) sendError('No entities configured');
    return;
  }
  for (var i = 0; i < config.entities.length; i++) {
    fetchEntity(i, force);
  }
}

function serviceFor(domain, action, brightness) {
  // Returns {domain, service, data}.
  if (action === 'toggle') {
    if (domain === 'scene' || domain === 'script') {
      return { domain: domain, service: 'turn_on', data: {} };
    }
    if (DOMAIN.hasOwnProperty(domain) && domain !== 'other') {
      return { domain: domain, service: 'toggle', data: {} };
    }
    return { domain: 'homeassistant', service: 'toggle', data: {} };
  }
  // set level
  if (brightness <= 0) {
    return { domain: domain, service: 'turn_off', data: {} };
  }
  if (domain === 'fan') {
    return { domain: 'fan', service: 'set_percentage', data: { percentage: brightness } };
  }
  return { domain: 'light', service: 'turn_on', data: { brightness_pct: brightness } };
}

function callService(index, action, brightness) {
  var cfg = config.entities[index];
  if (!cfg) return;
  var svc = serviceFor(cfg.domain, action, brightness);
  svc.data.entity_id = cfg.id;
  haRequest(
    'POST',
    '/api/services/' + svc.domain + '/' + svc.service,
    svc.data,
    function(err) {
      if (err) {
        sendError(err);
        // Re-send cached state so the watch clears its pending marker.
        if (cache[index]) sendEntity(index, cache[index]);
        return;
      }
      // HA applies most service calls immediately, but some integrations
      // report the new state a moment later; read back after a short delay.
      setTimeout(function() {
        fetchEntity(index, true);
      }, 400);
    }
  );
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------
var pollTimer = null;

function startPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = setInterval(function() {
    fetchAll(false);
  }, POLL_MS);
}

Pebble.addEventListener('ready', function() {
  loadConfig();
  fetchAll(true);
  startPolling();
  discoverEntities();
});

Pebble.addEventListener('appmessage', function(e) {
  var p = e.payload;
  var cmd = p.CMD;
  var index = p.INDEX | 0;
  if (cmd === CMD.REQUEST_ALL) {
    fetchAll(true);
  } else if (cmd === CMD.TOGGLE) {
    callService(index, 'toggle');
  } else if (cmd === CMD.SET_BRIGHTNESS) {
    callService(index, 'level', p.BRIGHTNESS | 0);
  }
});

var activeClay = null;

Pebble.addEventListener('showConfiguration', function() {
  activeClay = makeClay();
  Pebble.openURL(activeClay.generateUrl());
});

Pebble.addEventListener('webviewclosed', function(e) {
  if (!e || !e.response) return;
  try {
    (activeClay || makeClay()).getSettings(e.response, false); // persists to localStorage
  } catch (err) {
    console.log('Config parse failed: ' + err);
    return;
  }
  activeClay = null;
  loadConfig();
  fetchAll(true);
  startPolling();
  discoverEntities();
});
