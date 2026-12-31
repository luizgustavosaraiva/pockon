// SPDX-License-Identifier: Apache-2.0
// What a plugin may ask to use (docs/plugin-package.md, Permissions): its manifest lists them, the person allows them,
// and the core lends nothing that was not allowed. One line each: the constant, its name in the manifest, the icon and
// the words on the screen that asks. tools/plugin.py reads the names from here. New ones go at the end: the order is
// what the gadget remembers.
PK_PERMISSION(MESSAGES_SEND, "messages:send", "send", TX_CAN_MESSAGES_SEND)
PK_PERMISSION(MESSAGES_RECEIVE, "messages:receive", "message", TX_CAN_MESSAGES_RECEIVE)
PK_PERMISSION(NOTICES_SHOW, "notices:show", "bell", TX_CAN_NOTICES_SHOW)
PK_PERMISSION(MOTION_READ, "motion:read", "motion", TX_CAN_MOTION_READ)
PK_PERMISSION(HOME_REPLACE, "home:replace", "home", TX_CAN_HOME_REPLACE)
PK_PERMISSION(SETTINGS_ADD, "settings:add", "settings", TX_CAN_SETTINGS_ADD)
PK_PERMISSION(BACKGROUND_RUN, "background:run", "clock", TX_CAN_BACKGROUND_RUN)
PK_PERMISSION(TALK_ANSWER, "talk:answer", "mic", TX_CAN_TALK_ANSWER)
PK_PERMISSION(VOICE_PLAY, "voice:play", "speaker", TX_CAN_VOICE_PLAY)
