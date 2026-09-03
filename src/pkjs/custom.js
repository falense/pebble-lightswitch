'use strict';

// Runs inside the Clay config page (serialized with toSource, so it must be
// self-contained: no references to anything outside this function).
//
// Wires the "Add entity" field to the entity textarea using the list of
// discovered entities passed in via clay.meta.userData.entities. Suggestions
// are rendered as our own tappable list rather than a <datalist>, because
// the Pebble app's webview does not reliably show datalist suggestions.
module.exports = function(minified) {
  var clayConfig = this;

  clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, function() {
    var entities = (clayConfig.meta.userData && clayConfig.meta.userData.entities) || [];
    var list = clayConfig.getItemByMessageKey('HA_ENTITIES');
    var picker = clayConfig.getItemById('entityPicker');
    var addBtn = clayConfig.getItemById('entityAdd');
    if (!list || !picker) return;

    var MAX_SUGGESTIONS = 8;
    var inputEl = picker.$manipulatorTarget[0];
    var rootEl = picker.$element[0];
    var labelEl = rootEl.querySelector('label');

    var style = document.createElement('style');
    style.textContent =
      '.ls-suggest{margin:0.2rem 0 0.4rem 0;border-radius:4px;overflow:hidden;' +
      'background:rgba(0,0,0,0.25);}' +
      '.ls-suggest div{padding:0.65rem 0.8rem;cursor:pointer;' +
      'border-bottom:1px solid rgba(255,255,255,0.08);}' +
      '.ls-suggest div:last-child{border-bottom:none;}' +
      '.ls-suggest div:active{background:rgba(255,255,255,0.12);}' +
      '.ls-suggest .ls-id{display:block;opacity:0.6;font-size:0.8em;font-family:monospace;}' +
      '.ls-suggest .ls-empty{opacity:0.6;cursor:default;}';
    document.head.appendChild(style);

    var box = document.createElement('div');
    box.className = 'ls-suggest';
    box.style.display = 'none';
    labelEl.insertAdjacentElement('afterend', box);

    function findEntity(text) {
      text = (text || '').trim();
      if (!text) return null;
      var lower = text.toLowerCase();
      for (var i = 0; i < entities.length; i++) {
        if (entities[i].id === text) return entities[i];
      }
      for (var j = 0; j < entities.length; j++) {
        if ((entities[j].name || '').toLowerCase() === lower) return entities[j];
      }
      // Unknown to discovery but looks like an entity id: allow it anyway.
      if (/^[a-z_]+\.[a-z0-9_]+$/.test(text)) return { id: text, name: '' };
      return null;
    }

    function alreadyListed(id) {
      var lines = (list.get() || '').split('\n');
      for (var i = 0; i < lines.length; i++) {
        if (lines[i].split('|')[0].trim() === id) return true;
      }
      return false;
    }

    function addEntity(ent) {
      if (!ent) return;
      if (!alreadyListed(ent.id)) {
        var line = ent.name && ent.name !== ent.id ? ent.id + ' | ' + ent.name : ent.id;
        var current = (list.get() || '').replace(/\s+$/, '');
        list.set(current ? current + '\n' + line : line);
      }
      picker.set('');
      renderSuggestions('');
    }

    function matches(query) {
      var q = query.trim().toLowerCase();
      if (!q) return [];
      var terms = q.split(/\s+/);
      var out = [];
      for (var i = 0; i < entities.length && out.length < MAX_SUGGESTIONS; i++) {
        var hay = (entities[i].id + ' ' + entities[i].name).toLowerCase();
        var ok = true;
        for (var t = 0; t < terms.length; t++) {
          if (hay.indexOf(terms[t]) < 0) { ok = false; break; }
        }
        if (ok && !alreadyListed(entities[i].id)) out.push(entities[i]);
      }
      return out;
    }

    function renderSuggestions(query) {
      while (box.firstChild) box.removeChild(box.firstChild);
      var q = (query || '').trim();
      if (!q) {
        box.style.display = 'none';
        return;
      }
      var found = matches(q);
      if (found.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'ls-empty';
        empty.textContent = entities.length
          ? 'No matches. Type a full entity id and press Add.'
          : 'No entity list yet. Save, then reopen this page.';
        box.appendChild(empty);
      }
      found.forEach(function(ent) {
        var row = document.createElement('div');
        row.setAttribute('data-id', ent.id);
        var name = document.createElement('span');
        name.textContent = ent.name;
        var id = document.createElement('span');
        id.className = 'ls-id';
        id.textContent = ent.id;
        row.appendChild(name);
        row.appendChild(id);
        // mousedown/touchstart so it wins against the input's blur.
        var pick = function(ev) {
          ev.preventDefault();
          addEntity(ent);
        };
        row.addEventListener('mousedown', pick);
        row.addEventListener('touchstart', pick);
        box.appendChild(row);
      });
      box.style.display = 'block';
    }

    inputEl.addEventListener('input', function() {
      renderSuggestions(inputEl.value);
    });
    inputEl.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        var found = matches(inputEl.value);
        addEntity(found.length === 1 ? found[0] : findEntity(inputEl.value));
      }
    });
    if (addBtn) {
      addBtn.on('click', function() {
        var found = matches(inputEl.value);
        addEntity(found.length === 1 ? found[0] : findEntity(inputEl.value));
      });
    }
  });
};
