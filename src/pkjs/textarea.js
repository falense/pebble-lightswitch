'use strict';

// Clay has no multi-line input; this custom component renders a <textarea>
// styled like Clay's built-in input so the entity list can be one-per-line.
module.exports = {
  name: 'textarea',
  template:
    '<div class="component component-input component-textarea">' +
    '  <label class="tap-highlight">' +
    '    <span class="label">{{{label}}}</span>' +
    '    <span class="input">' +
    '      <textarea data-manipulator-target rows="{{rows}}" ' +
    '        placeholder="{{placeholder}}" spellcheck="false" ' +
    '        autocapitalize="off" autocorrect="off"></textarea>' +
    '    </span>' +
    '  </label>' +
    '  {{if description}}<div class="description">{{{description}}}</div>{{/if}}' +
    '</div>',
  style:
    '.component-textarea textarea {' +
    '  width: 100%; box-sizing: border-box; resize: vertical;' +
    '  font-family: monospace; font-size: 0.9em; line-height: 1.3;' +
    '  background: transparent; color: inherit; border: none; outline: none;' +
    '  padding: 0.3rem 0;' +
    '}',
  manipulator: 'val',
  defaults: {
    label: '',
    description: '',
    placeholder: '',
    rows: 8
  }
};
