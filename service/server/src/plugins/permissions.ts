import { tr } from "../i18n";
// What a plugin may ask to use, in the words of the dashboard. The list is the gadget's: gadget/include/pockon/permissions.h
// (a test compares the two).
const WORDS: Record<string, string> = {
  get "messages:send"() { return tr("error.plugins.permissions.send_messages_to_its_platform"); },
  get "messages:receive"() { return tr("error.plugins.permissions.receive_messages_from_its_platform"); },
  get "notices:show"() { return tr("error.plugins.permissions.show_notices"); },
  get "motion:read"() { return tr("error.plugins.permissions.detect_motion"); },
  get "home:replace"() { return tr("error.plugins.permissions.replace_the_home_screen"); },
  get "settings:add"() { return tr("error.plugins.permissions.appear_in_the_gadget_settings"); },
  get "background:run"() { return tr("error.plugins.permissions.run_when_the_app_is"); },
  get "talk:answer"() { return tr("error.plugins.permissions.listen_while_you_hold_the"); },
  get "voice:play"() { return tr("error.plugins.permissions.speak_aloud"); },
};

export const known = Object.keys(WORDS);
export const permission = (id: string) => ({ id, words: WORDS[id] ?? id });
