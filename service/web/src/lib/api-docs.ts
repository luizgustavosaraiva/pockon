import { tr } from "./i18n";
// The API's calls, as the dashboard's API page shows them. A test (server/test/calls.test.ts) checks that every call the
// service answers is here, and nothing else.
export type Field = { name: string; type: string; needed?: boolean; what: string };
export type Call = {
  method: "GET" | "POST" | "DELETE";
  path: string;
  title: string;
  what: string;
  fields: Field[];
  sends?: object;
  answers: object;
};

const GADGET: Field = { name: "gadget", get type() { return tr("api_docs.text"); }, get what() { return tr("api_docs.gadget_name_or_id_omit"); } };
const FROM: Field = { name: "from", get type() { return tr("api_docs.text_up_to_24"); }, get what() { return tr("api_docs.sender_shown_instead_of_the"); } };

export const CALLS: Call[] = [
  {
    method: "POST",
    path: "/notify",
    get title() { return tr("api_docs.send_a_notice"); },
    get what() { return tr("api_docs.the_notice_appears_immediately_with"); },
    fields: [
      { name: "title", get type() { return tr("api_docs.text_up_to_60"); }, needed: true, get what() { return tr("api_docs.what_happened"); } },
      { name: "text", get type() { return tr("api_docs.text_up_to_280"); }, get what() { return tr("api_docs.details_scroll_on_the_gadget"); } },
      { name: "urgent", get type() { return tr("api_docs.true_or_false"); }, get what() { return tr("api_docs.plays_three_times"); } },
      GADGET,
      FROM,
    ],
    sends: { get title() { return tr("api_docs.incoming_shipment"); }, get text() { return tr("api_docs.invoice_4812_arrived_at_the"); } },
    answers: { id: "b1c2…", gadgets: [{ id: "a7f0…", get name() { return tr("api_docs.desk"); } }] },
  },
  {
    method: "POST",
    path: "/ask",
    get title() { return tr("api_docs.request_approval"); },
    get what() { return tr("api_docs.shows_a_question_with_one"); },
    fields: [
      { name: "title", get type() { return tr("api_docs.text_up_to_60"); }, needed: true, get what() { return tr("api_docs.the_question"); } },
      { name: "text", get type() { return tr("api_docs.text_up_to_280"); }, get what() { return tr("api_docs.exactly_what_will_happen"); } },
      { name: "options", get type() { return tr("api_docs.1_or_2_strings_up"); }, get what() { return tr("api_docs.buttons_rejection_first_defaults_to"); } },
      { name: "timeoutSec", get type() { return tr("api_docs.number_10_to_600"); }, get what() { return tr("api_docs.how_long_it_stays_on"); } },
      { name: "wait", get type() { return tr("api_docs.true_or_false"); }, get what() { return tr("api_docs.false_returns_pending_immediately_by"); } },
      GADGET,
      FROM,
    ],
    sends: { get title() { return tr("api_docs.release_order_4812"); }, get options() { return [tr("api_docs.reject"), tr("api_docs.release")]; }, timeoutSec: 300 },
    answers: { id: "b1c2…", status: "answered", get choice() { return tr("api_docs.release"); }, index: 1, gadget: { id: "a7f0…", get name() { return tr("api_docs.desk"); } } },
  },
  {
    method: "POST",
    path: "/question",
    get title() { return tr("api_docs.ask_a_question"); },
    get what() { return tr("api_docs.displays_a_question_with_a"); },
    fields: [
      { name: "question", get type() { return tr("api_docs.text_up_to_280"); }, needed: true, get what() { return tr("api_docs.the_question"); } },
      { name: "options", get type() { return tr("api_docs.up_to_8_label_note"); }, get what() { return tr("api_docs.answers_with_a_label_up"); } },
      { name: "many", get type() { return tr("api_docs.true_or_false"); }, get what() { return tr("api_docs.allows_multiple_selections"); } },
      { name: "say", get type() { return tr("api_docs.true_or_false"); }, get what() { return tr("api_docs.allows_voice_replies_defaults_to"); } },
      { name: "part", get type() { return tr("api_docs.text_up_to_12"); }, get what() { return tr("api_docs.position_in_a_series_like"); } },
      { name: "timeoutSec", get type() { return tr("api_docs.number_10_to_600"); }, get what() { return tr("api_docs.how_long_it_stays_on"); } },
      { name: "wait", get type() { return tr("api_docs.true_or_false"); }, get what() { return tr("api_docs.false_returns_pending_immediately_by"); } },
      GADGET,
      FROM,
    ],
    sends: { get question() { return tr("api_docs.which_database"); }, options: [{ label: "Postgres", get note() { return tr("api_docs.the_existing_one"); } }, { label: "SQLite" }] },
    answers: { id: "b1c2…", status: "answered", picks: [0], choices: ["Postgres"], said: null, gadget: { id: "a7f0…", get name() { return tr("api_docs.desk"); } } },
  },
  {
    method: "GET",
    path: "/ask/:id",
    get title() { return tr("api_docs.view_an_approval_or_question"); },
    get what() { return tr("api_docs.the_result_of_an_approval"); },
    fields: [{ name: "wait", get type() { return tr("api_docs.seconds_up_to_240"); }, get what() { return tr("api_docs.in_the_url_wait_60"); } }],
    answers: { id: "b1c2…", status: "pending" },
  },
  {
    method: "DELETE",
    path: "/ask/:id",
    get title() { return tr("api_docs.cancel_an_approval"); },
    get what() { return tr("api_docs.removes_the_question_from_the"); },
    fields: [],
    answers: { id: "b1c2…", cancelled: true },
  },
  {
    method: "GET",
    path: "/gadgets",
    get title() { return tr("api_docs.list_gadgets"); },
    get what() { return tr("api_docs.gadgets_the_key_can_reach"); },
    fields: [],
    answers: { gadgets: [{ id: "a7f0…", get name() { return tr("api_docs.desk"); }, online: true, language: "pt-BR" }] },
  },
];

export const errors = (): [number, string][] => [
  [400, tr("api_docs.the_message_identifies_the_invalid")],
  [401, tr("api_docs.missing_or_invalid_key")],
  [403, tr("api_docs.this_key_doesnt_allow_that")],
  [404, tr("api_docs.the_gadget_or_approval_doesnt")],
  [409, tr("api_docs.this_account_has_no_gadgets")],
  [429, tr("api_docs.more_than_20_messages_in")],
];

export function curl(c: Call, base: string, key = "$POCKON_KEY") {
  const url = `${base}/api/v1${c.path.replace(":id", "ID")}`;
  const head = [`curl${c.method === "GET" ? "" : ` -X ${c.method}`} ${url}`, `-H "Authorization: Bearer ${key}"`];
  if (c.sends) head.push(`-H "Content-Type: application/json"`, `-d '${JSON.stringify(c.sends).replace(/'/g, `'\\''`)}'`);
  return head.join(" \\\n  ");
}
