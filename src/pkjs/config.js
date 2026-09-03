'use strict';

// Clay configuration page. The messageKey names here are only used as
// localStorage keys; nothing from this page is sent to the watch directly.
module.exports = [
  {
    type: 'heading',
    defaultValue: 'Lightswitch'
  },
  {
    type: 'text',
    defaultValue:
      'Control Home Assistant entities from your wrist. The URL and token ' +
      'stay on the phone; the watch only ever sees entity names and states.'
  },
  {
    type: 'section',
    items: [
      {
        type: 'heading',
        defaultValue: 'Home Assistant'
      },
      {
        type: 'input',
        messageKey: 'HA_URL',
        label: 'URL',
        defaultValue: '',
        attributes: {
          placeholder: 'https://homeassistant.local:8123',
          type: 'url',
          autocapitalize: 'off',
          autocorrect: 'off'
        },
        description: 'Base URL of your Home Assistant instance, without a trailing slash.'
      },
      {
        type: 'input',
        messageKey: 'HA_TOKEN',
        label: 'Long-lived access token',
        defaultValue: '',
        attributes: {
          type: 'password',
          autocapitalize: 'off',
          autocorrect: 'off'
        },
        description:
          'Create one under your user profile in Home Assistant ' +
          '(Security tab, "Long-lived access tokens").'
      }
    ]
  },
  {
    type: 'section',
    items: [
      {
        type: 'heading',
        defaultValue: 'Entities'
      },
      {
        type: 'textarea',
        messageKey: 'HA_ENTITIES',
        label: 'One entity per line',
        defaultValue: '',
        placeholder: 'light.kitchen\nlight.bedroom | Bedroom\nswitch.fan',
        description:
          'Add an optional short label after a pipe, e.g. ' +
          '<code>light.living_room | Living</code>. Without a label the ' +
          'friendly name from Home Assistant is used. Supported domains: ' +
          'light, switch, input_boolean, fan, scene, script. Max 20.'
      }
    ]
  },
  {
    type: 'submit',
    defaultValue: 'Save'
  }
];
