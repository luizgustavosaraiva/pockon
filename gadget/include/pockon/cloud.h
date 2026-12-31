// The link to the Pockon service (docs/service.md), in the portable core: registering the gadget, its status, the
// pairing code and requests from the dashboard (find the gadget). The port runs pk_cloud_step() in a task of its own.
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "pockon/ui.h"

// `fill` gives the status to send (battery, Wi-Fi); it is called from the link's task.
// `board` is the board's name for people, `model` its id (boards/*/board.json): updates are per model.
// `default_url` is empty in the firmware people install: the address comes from the person (docs/setup-page.md).
void pk_cloud_init(const char *default_url, const char *version, const char *board, const char *model,
                   void (*fill)(pk_ui_status_t *st));
// One exchange with the service; returns how many ms to wait before the next (pk_port_cloud_wake() ends the wait).
uint32_t pk_cloud_step(void);
// The service's address, in use or about to be; and a new one from the person (empty: the firmware's own, or none). False with
// the reason in `why` when it is not an address. Another service is another account: the old one's token is never sent to
// the new one. The ones where the gadget was linked are kept, each with its token, and going back to one asks for no code.
void pk_cloud_server(char *out, size_t len);
bool pk_cloud_set_server(const char *url, pk_tx_t *why);
// The list of the screen Painel: 0 is the one in use, if there is one, then the others kept. False past the last.
bool pk_cloud_panel(int i, char *out, size_t len);
void pk_cloud_panel_forget(const char *url);  // one that is not in use
void pk_cloud_status(pk_cloud_t *out);
// For another request of this gadget to the service (a talk): the address of `path` there, and the token that goes with
// it. False while it has none.
bool pk_cloud_link(char *url, size_t url_len, const char *path, char *token, size_t token_len);
void pk_cloud_pairing(bool on);
// The person stopped "find the gadget" on the gadget (`how`: "touch", "button" or "timeout"): the service is told.
void pk_cloud_found(const char *find_id, const char *how);
// Install the update the service offered (pk_cloud_t.update_version): download, check, write, restart.
void pk_cloud_update_start(void);
// A screen is waiting on the service (Atualizar): ask every few seconds instead of waiting at it.
void pk_cloud_retry(void);  // after an exchange that failed: tries again now, and not at its time
void pk_cloud_attentive(bool on);
// Notices and approvals (docs/api.md): the first open one, and what the person did with it (an option's index, or -1
// for a notice seen). The service is told at once.
bool pk_cloud_message(int i, pk_msg_t *out);

// What a plugin's platform sent through the service (docs/connecting-a-platform.md). It stays as it is until
// pk_cloud_event_done(), for the task that draws the screens; then the service sends the next one.
#define PK_EVENT_MAX 4096
typedef struct { const char *plugin, *data; size_t len; } pk_platform_event_t;  // `data` ends in a zero that `len` does not count
bool pk_cloud_event(pk_platform_event_t *out);
void pk_cloud_event_done(void);
void pk_cloud_message_done(const char *id, int choice);
bool pk_cloud_question(const char *id, pk_question_t *out);
void pk_cloud_answer(const char *id, uint8_t picks, const char *said);

// The newest minutes of a recording made here that the person did not see yet (docs/recorder.md), and what they did with
// them: seen, made again, its sound kept or erased.
bool pk_cloud_minutes(pk_minutes_t *out);
void pk_cloud_minutes_done(const char *id, pk_minutes_do_t what);

// The owner's brain (docs/brain.md): the works that show here, and what it asks the gadget to do. An order stays until
// pk_cloud_order_done(), which tells the service; the same one sent again is only told again.
bool pk_cloud_work(int i, pk_work_t *out);
void pk_cloud_work_stop(int id);
// "Meu dia": the owner's agenda, lists and notes, and what the person did there (pockon/ui.h).
bool pk_cloud_plan(int i, pk_plan_t *out);
bool pk_cloud_list(int i, pk_list_t *out);
bool pk_cloud_memo(int i, pk_memo_t *out);
bool pk_cloud_said(int i, pk_said_t *out);
bool pk_cloud_day_do(pk_day_do_t what, int id, const char *msg);
bool pk_cloud_order(pk_order_t *out);
void pk_cloud_order_done(const pk_order_done_t *how);
