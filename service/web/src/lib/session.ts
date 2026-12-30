import { tr } from "@/lib/i18n";
// Who is in, and asking it again after a login, a logout or a change to the account: the router brings the answer to
// the screens.
import { useQueryClient } from "@tanstack/react-query";
import { useRevalidator, useRouteLoaderData } from "react-router";
import { type Session, session } from "@/lib/queries";

export function useSessionChanged() {
  const client = useQueryClient();
  const { revalidate } = useRevalidator();
  return () => {
    client.removeQueries({ queryKey: session.queryKey });
    return revalidate();
  };
}

/** Who is in, for the screens inside. */
export function useUser() {
  const s = useRouteLoaderData<Session>("session");
  if (s?.kind !== "in") throw new Error(tr("session.youve_been_signed_out_reload"));
  return s.user;
}
