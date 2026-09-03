'use strict';

// Clay configuration page. Built fresh each time the page is opened so the
// discovered-entity status can be shown. The messageKey names here are only
// used as localStorage keys; nothing from this page is sent to the watch.
//
// discovery: { entities: [{id, name}], ts: <ms epoch> } or null.
module.exports = function buildConfig(discovery) {
  var status;
  if (!discovery) {
    status =
      'No entity list yet. Save the URL and token above, then reopen this ' +
      'page to get suggestions from Home Assistant.';
  } else if (discovery.error) {
    status = 'Could not fetch entities: ' + discovery.error + '. Saving retries.';
  } else {
    var when = new Date(discovery.ts);
    var hh = ('0' + when.getHours()).slice(-2);
    var mm = ('0' + when.getMinutes()).slice(-2);
    status =
      discovery.entities.length + ' entities found, refreshed ' + hh + ':' + mm +
      '. The list is refreshed every time the watch app starts and every ' +
      'time you press Save.';
  }

  return [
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
          type: 'input',
          id: 'entityPicker',
          label: 'Add entity',
          defaultValue: '',
          attributes: {
            placeholder: 'Type to search...',
            autocomplete: 'off',
            autocapitalize: 'off',
            autocorrect: 'off'
          },
          description: status
        },
        {
          type: 'button',
          id: 'entityAdd',
          defaultValue: 'Add to list'
        },
        {
          type: 'textarea',
          messageKey: 'HA_ENTITIES',
          label: 'Entities on the watch, in order',
          defaultValue: '',
          placeholder: 'light.kitchen\nlight.bedroom | Bedroom\nswitch.fan',
          description:
            'One per line. The text after a pipe is the label shown on the ' +
            'watch; without one the friendly name from Home Assistant is used. ' +
            'Reorder or delete lines freely. Supported domains: light, switch, ' +
            'input_boolean, fan, scene, script. Max 20.'
        }
      ]
    },
    {
      type: 'submit',
      defaultValue: 'Save'
    }
  ];
};
