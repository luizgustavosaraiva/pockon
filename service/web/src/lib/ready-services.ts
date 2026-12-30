import { tr } from "@/lib/i18n";
// The services that connect with one button, in Cérebro › Serviços. This is only a list, as a phone book is: each one is an
// ordinary MCP server on the internet, and the service talks to all of them in the same way (docs/brain.md, "Services").
// One enters only after `Pockon` reached its login page without a client registered by hand, at the address its owner
// publishes. The logos are Simple Icons' (CC0), or, for who has none there, the one of the service's own site.
import logos from "@/design/service-logos.json";

export type Ready = { id: string; name: string; about: string; url: string; asks: [string, string, string] };

export const READY: { group: string; services: Ready[] }[] = [
  {
    get group() { return tr("ready_services.work"); },
    services: [
      { id: "notion", name: "Notion", get about() { return tr("ready_services.pages_tasks_and_databases"); }, url: "https://mcp.notion.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.what_did_i_write_about"), tr("ready_services.create_a_page_with_todays"), tr("ready_services.which_project_tasks_are_overdue")]; } },
      { id: "linear", name: "Linear", get about() { return tr("ready_services.software_tasks_and_projects"); }, url: "https://mcp.linear.app/mcp", get asks(): Ready["asks"] { return [tr("ready_services.whats_on_my_plate_in"), tr("ready_services.create_a_task_to_review"), tr("ready_services.what_changed_in_the_project")]; } },
      { id: "todoist", name: "Todoist", get about() { return tr("ready_services.your_to_do_list"); }, url: "https://ai.todoist.net/mcp", get asks(): Ready["asks"] { return [tr("ready_services.whats_left_to_do_today"), tr("ready_services.remind_me_in_todoist_to"), tr("ready_services.mark_grocery_shopping_as_done")]; } },
      { id: "clickup", name: "ClickUp", get about() { return tr("ready_services.team_tasks_and_documents"); }, url: "https://mcp.clickup.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.what_tasks_are_assigned_to"), tr("ready_services.create_a_task_for_the"), tr("ready_services.whats_overdue_this_week")]; } },
      { id: "jira", get name() { return tr("ready_services.jira_and_confluence"); }, get about() { return tr("ready_services.atlassian_issues_and_pages"); }, url: "https://mcp.atlassian.com/v2/mcp", get asks(): Ready["asks"] { return [tr("ready_services.which_issues_are_assigned_to"), tr("ready_services.summarize_the_latest_release_page"), tr("ready_services.open_an_issue_for_a")]; } },
      { id: "monday", name: "Monday", get about() { return tr("ready_services.boards_and_workflows"); }, url: "https://mcp.monday.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.hows_the_sales_board_looking"), tr("ready_services.whats_due_this_week"), tr("ready_services.mark_the_new_client_item")]; } },
      { id: "airtable", name: "Airtable", get about() { return tr("ready_services.tables_and_databases"); }, url: "https://mcp.airtable.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.how_many_new_customers_joined"), tr("ready_services.find_the_print_shops_contact"), tr("ready_services.add_a_row_to_the")]; } },
    ],
  },
  {
    get group() { return tr("ready_services.meetings"); },
    services: [
      { id: "calendly", name: "Calendly", get about() { return tr("ready_services.view_and_book_time_slots"); }, url: "https://mcp.calendly.com/", get asks(): Ready["asks"] { return [tr("ready_services.who_booked_time_with_me"), tr("ready_services.when_am_i_free_next"), tr("ready_services.how_many_meetings_do_i")]; } },
      { id: "granola", name: "Granola", get about() { return tr("ready_services.meeting_notes"); }, url: "https://mcp.granola.ai/mcp", get asks(): Ready["asks"] { return [tr("ready_services.what_did_we_decide_at"), tr("ready_services.what_did_i_commit_to"), tr("ready_services.when_did_we_discuss_pricing")]; } },
    ],
  },
  {
    get group() { return tr("ready_services.email_google_and_slack"); },
    services: [
      { id: "zapier", name: "Zapier", get about() { return tr("ready_services.gmail_calendar_drive_slack_and"); }, url: "https://mcp.zapier.com/api/v1/connect", get asks(): Ready["asks"] { return [tr("ready_services.any_important_emails_today"), tr("ready_services.whats_on_my_calendar_tomorrow"), tr("ready_services.tell_the_team_on_slack")]; } },
      { id: "composio", name: "Composio", get about() { return tr("ready_services.gmail_calendar_drive_slack_and_2"); }, url: "https://connect.composio.dev/mcp", get asks(): Ready["asks"] { return [tr("ready_services.summarize_todays_emails"), tr("ready_services.schedule_lunch_for_friday_at"), tr("ready_services.find_the_proposal_in_drive")]; } },
      { id: "resend", name: "Resend", get about() { return tr("ready_services.send_emails"); }, url: "https://mcp.resend.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.email_me_this_report"), tr("ready_services.was_the_last_email_delivered"), tr("ready_services.which_domains_do_i_have")]; } },
    ],
  },
  {
    get group() { return tr("ready_services.your_business"); },
    services: [
      { id: "mercadopago", name: "Mercado Pago", get about() { return tr("ready_services.payments_and_integrations"); }, url: "https://mcp.mercadopago.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.which_apps_do_i_have"), tr("ready_services.how_do_i_create_a"), tr("ready_services.is_my_integration_ready_to")]; } },
      { id: "stripe", name: "Stripe", get about() { return tr("ready_services.payments_and_subscriptions"); }, url: "https://mcp.stripe.com/", get asks(): Ready["asks"] { return [tr("ready_services.whats_my_stripe_balance"), tr("ready_services.who_subscribed_this_week"), tr("ready_services.did_any_charges_fail_today")]; } },
    ],
  },
  {
    get group() { return tr("ready_services.websites_and_systems"); },
    services: [
      { id: "cloudflare", name: "Cloudflare", get about() { return tr("ready_services.domains_and_websites"); }, url: "https://mcp.cloudflare.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.which_domains_do_i_have_2"), tr("ready_services.are_any_domains_having_issues"), tr("ready_services.show_me_my_sites_dns")]; } },
      { id: "vercel", name: "Vercel", get about() { return tr("ready_services.websites_and_deployments"); }, url: "https://mcp.vercel.com/", get asks(): Ready["asks"] { return [tr("ready_services.did_the_last_deployment_succeed"), tr("ready_services.which_projects_do_i_have"), tr("ready_services.why_did_the_deployment_fail")]; } },
      { id: "sentry", name: "Sentry", get about() { return tr("ready_services.errors_in_your_systems"); }, url: "https://mcp.sentry.dev/mcp", get asks(): Ready["asks"] { return [tr("ready_services.any_new_errors_today"), tr("ready_services.which_error_affects_the_most"), tr("ready_services.explain_the_latest_error")]; } },
      { id: "supabase", name: "Supabase", get about() { return tr("ready_services.databases_and_projects"); }, url: "https://mcp.supabase.com/mcp", get asks(): Ready["asks"] { return [tr("ready_services.which_projects_do_i_have"), tr("ready_services.how_many_users_signed_in"), tr("ready_services.any_database_warnings")]; } },
    ],
  },
];

const bare = (url: string) => url.replace(/\/$/, "");
const ALL = READY.flatMap((g) => g.services);
/** The one of the list at this address, if any: a connected service then shows with its logo. */
export const readyAt = (url: string) => ALL.find((r) => bare(r.url) === bare(url));
export type Logo = { box: string; d: string };
export const logoOf = (id?: string): Logo | undefined => (id ? (logos as Record<string, Logo>)[id] : undefined);
