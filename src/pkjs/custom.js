'use strict';

// Runs inside the Clay config page (serialized with toSource, so it must be
// self-contained: no references to anything outside this function).
//
// Implements the entity editor:
//   - "Add entity" search box with a tappable suggestion list built from the
//     discovered entities passed in via clay.meta.userData.entities
//   - a managed list of chosen entities with label field, move up/down and
//     remove buttons
// The list is persisted as JSON in the hidden HA_ENTITIES input, which Clay
// saves like any other setting.
module.exports = function(minified) {
  var clayConfig = this;

  clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, function() {
    var entities = (clayConfig.meta.userData && clayConfig.meta.userData.entities) || [];
    var store = clayConfig.getItemByMessageKey('HA_ENTITIES');
    var picker = clayConfig.getItemById('entityPicker');
    var addBtn = clayConfig.getItemById('entityAdd');
    var listItem = clayConfig.getItemById('entityList');
    if (!store || !picker || !listItem) return;

    var MAX_ENTITIES = 20;
    var MAX_SUGGESTIONS = 8;

    var nameById = {};
    entities.forEach(function(ent) { nameById[ent.id] = ent.name; });

    // --- storage ----------------------------------------------------------

    // Accepts the JSON format and the legacy "id | label" text format.
    function parseStore(text) {
      text = (text || '').trim();
      if (!text) return [];
      if (text.charAt(0) === '[') {
        try {
          var arr = JSON.parse(text);
          if (Array.isArray(arr)) {
            return arr.filter(function(r) { return r && r.id; }).map(function(r) {
              return { id: String(r.id), label: String(r.label || '') };
            });
          }
        } catch (e) { /* fall through to legacy parsing */ }
      }
      var rows = [];
      text.split(/[\n,]+/).forEach(function(line) {
        line = line.trim();
        if (!line || line.charAt(0) === '#') return;
        var parts = line.split('|');
        var id = parts[0].trim();
        if (id.indexOf('.') < 0) return;
        rows.push({ id: id, label: parts.length > 1 ? parts.slice(1).join('|').trim() : '' });
      });
      return rows;
    }

    var rows = parseStore(store.get());

    function persist() {
      store.set(JSON.stringify(rows.map(function(r) {
        return r.label ? { id: r.id, label: r.label } : { id: r.id };
      })));
    }

    function indexOfId(id) {
      for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return i;
      return -1;
    }

    // --- DOM scaffolding --------------------------------------------------

    store.$element[0].style.display = 'none';

    var style = document.createElement('style');
    style.textContent =
      '.ls-suggest{margin:0.2rem 0 0.4rem 0;border-radius:4px;overflow:hidden;' +
      'background:rgba(0,0,0,0.25);}' +
      '.ls-suggest div{padding:0.65rem 0.8rem;cursor:pointer;' +
      'border-bottom:1px solid rgba(255,255,255,0.08);}' +
      '.ls-suggest div:last-child{border-bottom:none;}' +
      '.ls-suggest div:active{background:rgba(255,255,255,0.12);}' +
      '.ls-id{display:block;opacity:0.6;font-size:0.8em;font-family:monospace;}' +
      '.ls-empty{opacity:0.6;cursor:default;}' +
      '.ls-list{padding:0 0 0.4rem 0;}' +
      '.ls-row{display:flex;flex-direction:column;gap:0.35rem;padding:0.6rem 0;' +
      'border-bottom:1px solid rgba(255,255,255,0.08);}' +
      '.ls-row:last-child{border-bottom:none;}' +
      '.ls-head{display:flex;align-items:center;gap:0.5rem;}' +
      '.ls-title{flex:1;min-width:0;overflow:hidden;}' +
      '.ls-name{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}' +
      '.ls-num{opacity:0.5;width:1.4rem;text-align:right;font-variant-numeric:tabular-nums;}' +
      // Clay gives every <button> min-width:12rem and auto margins; undo that.
      '.ls-list .ls-btn{background:rgba(255,255,255,0.12);border:none;border-radius:4px;' +
      'color:inherit;font:inherit;font-size:1.05em;line-height:1;text-transform:none;' +
      'width:2.4rem;min-width:0;max-width:2.4rem;height:2.4rem;margin:0;padding:0;' +
      'display:inline-block;cursor:pointer;flex:none;}' +
      '.ls-list .ls-btn:disabled{opacity:0.25;cursor:default;}' +
      '.ls-list .ls-btn:active:not(:disabled){background:rgba(255,255,255,0.25);}' +
      '.ls-list .ls-btn.ls-del{background:rgba(255,80,80,0.35);}' +
      '.ls-label{width:100%;box-sizing:border-box;background:rgba(0,0,0,0.25);color:inherit;' +
      'border:none;border-radius:4px;padding:0.5rem 0.7rem;font:inherit;}' +
      '.ls-label::placeholder{opacity:0.5;}' +
      '.ls-listempty{opacity:0.6;padding:0.6rem 0;}' +
      '.ls-count{opacity:0.6;font-size:0.85em;padding:0.2rem 0 0.4rem 0;}';
    document.head.appendChild(style);

    var pickerRoot = picker.$element[0];
    var inputEl = picker.$manipulatorTarget[0];
    var suggestBox = document.createElement('div');
    suggestBox.className = 'ls-suggest';
    suggestBox.style.display = 'none';
    pickerRoot.querySelector('label').insertAdjacentElement('afterend', suggestBox);

    // The list lives inside the "entityList" text item, replacing its content.
    var listRoot = listItem.$element[0];
    listRoot.innerHTML = '';
    var listBox = document.createElement('div');
    listBox.className = 'ls-list';
    listRoot.appendChild(listBox);

    // --- suggestion search ----------------------------------------------

    function findExact(text) {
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
        if (ok && indexOfId(entities[i].id) < 0) out.push(entities[i]);
      }
      return out;
    }

    function renderSuggestions(query) {
      while (suggestBox.firstChild) suggestBox.removeChild(suggestBox.firstChild);
      var q = (query || '').trim();
      if (!q) { suggestBox.style.display = 'none'; return; }
      var found = matches(q);
      if (found.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'ls-empty';
        empty.textContent = entities.length
          ? 'No matches. Type a full entity id and press Add.'
          : 'No entity list yet. Save, then reopen this page.';
        suggestBox.appendChild(empty);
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
        var pick = function(ev) { ev.preventDefault(); addEntity(ent); };
        row.addEventListener('mousedown', pick);
        row.addEventListener('touchstart', pick);
        suggestBox.appendChild(row);
      });
      suggestBox.style.display = 'block';
    }

    function addFromInput() {
      var found = matches(inputEl.value);
      addEntity(found.length === 1 ? found[0] : findExact(inputEl.value));
    }

    inputEl.addEventListener('input', function() { renderSuggestions(inputEl.value); });
    inputEl.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); addFromInput(); }
    });
    if (addBtn) addBtn.on('click', addFromInput);

    // --- managed list -----------------------------------------------------

    function addEntity(ent) {
      if (!ent) return;
      if (indexOfId(ent.id) < 0) {
        if (rows.length >= MAX_ENTITIES) {
          renderList('Maximum of ' + MAX_ENTITIES + ' entities reached.');
          return;
        }
        rows.push({ id: ent.id, label: '' });
        persist();
      }
      picker.set('');
      renderSuggestions('');
      renderList();
    }

    function move(index, delta) {
      var j = index + delta;
      if (j < 0 || j >= rows.length) return;
      var tmp = rows[index]; rows[index] = rows[j]; rows[j] = tmp;
      persist();
      renderList();
    }

    function remove(index) {
      rows.splice(index, 1);
      persist();
      renderList();
    }

    function button(text, title, onClick, extraClass) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'ls-btn' + (extraClass ? ' ' + extraClass : '');
      b.textContent = text;
      b.title = title;
      b.addEventListener('click', function(ev) { ev.preventDefault(); onClick(); });
      return b;
    }

    function renderList(notice) {
      while (listBox.firstChild) listBox.removeChild(listBox.firstChild);

      var count = document.createElement('div');
      count.className = 'ls-count';
      count.textContent = notice || (rows.length + ' of ' + MAX_ENTITIES + ' entities. ' +
        'The watch shows them in this order.');
      listBox.appendChild(count);

      if (rows.length === 0) {
        var empty = document.createElement('div');
        empty.className = 'ls-listempty';
        empty.textContent = 'Nothing yet. Search above to add an entity.';
        listBox.appendChild(empty);
        return;
      }

      rows.forEach(function(r, i) {
        var row = document.createElement('div');
        row.className = 'ls-row';
        row.setAttribute('data-id', r.id);

        var head = document.createElement('div');
        head.className = 'ls-head';

        var num = document.createElement('span');
        num.className = 'ls-num';
        num.textContent = String(i + 1);

        var title = document.createElement('div');
        title.className = 'ls-title';
        var name = document.createElement('span');
        name.className = 'ls-name';
        name.textContent = nameById[r.id] || r.id;
        var id = document.createElement('span');
        id.className = 'ls-id';
        id.textContent = r.id;
        title.appendChild(name);
        title.appendChild(id);

        var up = button('▲', 'Move up', function() { move(i, -1); });
        var down = button('▼', 'Move down', function() { move(i, 1); });
        var del = button('✕', 'Remove', function() { remove(i); }, 'ls-del');
        up.disabled = i === 0;
        down.disabled = i === rows.length - 1;

        head.appendChild(num);
        head.appendChild(title);
        head.appendChild(up);
        head.appendChild(down);
        head.appendChild(del);

        var label = document.createElement('input');
        label.type = 'text';
        label.className = 'ls-label';
        label.value = r.label;
        label.placeholder = 'Label on watch (default: ' + (nameById[r.id] || r.id.split('.')[1]) + ')';
        label.setAttribute('autocapitalize', 'words');
        label.setAttribute('autocorrect', 'off');
        label.addEventListener('input', function() {
          r.label = label.value.trim();
          persist();
        });

        row.appendChild(head);
        row.appendChild(label);
        listBox.appendChild(row);
      });
    }

    persist();  // normalise legacy text into JSON right away
    renderList();
  });
};
