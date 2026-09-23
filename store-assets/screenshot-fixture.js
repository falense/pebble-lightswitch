'use strict';

// Emulator-only companion, inserted into build/store-preview.pbw by capture.py.
// Never bundled by wscript: no network, credentials, or phone storage access.
var entities = [
  {name: 'Living room', domain: 0, state: 1, level: 65, adjustable: true},
  {name: 'Desk lamp', domain: 1, state: 0, level: 0, adjustable: false},
  {name: 'Movie time', domain: 3, state: 0, level: 0, adjustable: false}
];
var queue = [];
var sending = false;

function send(message) {
  queue.push(message);
  pump();
}

function pump() {
  if (sending || !queue.length) return;
  sending = true;
  Pebble.sendAppMessage(queue.shift(), function() {
    sending = false;
    pump();
  }, function() {
    sending = false;
    pump();
  });
}

function sync() {
  send({CMD: 10, COUNT: entities.length});
  var bytes = [];
  entities.forEach(function(entity, index) {
    bytes.push(index, entity.domain, entity.state, entity.level, entity.adjustable ? 1 : 0);
    for (var i = 0; i < entity.name.length; i++) bytes.push(entity.name.charCodeAt(i));
    bytes.push(0);
  });
  send({CMD: 11, ENTITIES: bytes});
}

Pebble.addEventListener('ready', sync);
Pebble.addEventListener('appmessage', function(event) {
  var message = event.payload;
  var entity = entities[message.INDEX];
  if (message.CMD === 1 && entity && entity.domain !== 3) {
    entity.state = entity.state ? 0 : 1;
  } else if (message.CMD === 2 && entity) {
    entity.level = Math.max(0, Math.min(100, message.BRIGHTNESS));
    entity.state = entity.level > 0 ? 1 : 0;
  }
  sync();
});
