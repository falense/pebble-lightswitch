'use strict';

// Runs inside the Clay config page (serialized with toSource, so it must be
// self-contained: no references to anything outside this function).
//
// Wires the "Add entity" autocomplete to the entity textarea using the list
// of discovered entities passed in via clay.meta.userData.entities.
module.exports = function(minified) {
  var clayConfig = this;

  clayConfig.on(clayConfig.EVENTS.AFTER_BUILD, function() {
    var entities = (clayConfig.meta.userData && clayConfig.meta.userData.entities) || [];
    var list = clayConfig.getItemByMessageKey('HA_ENTITIES');
    var picker = clayConfig.getItemById('entityPicker');
    var addBtn = clayConfig.getItemById('entityAdd');
    if (!list || !picker) return;

    // Native <datalist> gives type-to-filter suggestions on both platforms.
    var datalist = document.createElement('datalist');
    datalist.id = 'ha-entities';
    entities.forEach(function(ent) {
      var opt = document.createElement('option');
      opt.value = ent.id;
      opt.label = ent.name;
      opt.textContent = ent.name;
      datalist.appendChild(opt);
    });
    document.body.appendChild(datalist);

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

    function addFromPicker() {
      var ent = findEntity(picker.get());
      if (!ent) return;
      if (!alreadyListed(ent.id)) {
        var line = ent.name && ent.name !== ent.id ? ent.id + ' | ' + ent.name : ent.id;
        var current = (list.get() || '').replace(/\s+$/, '');
        list.set(current ? current + '\n' + line : line);
      }
      picker.set('');
    }

    picker.on('change', addFromPicker);
    if (addBtn) addBtn.on('click', addFromPicker);
  });
};
