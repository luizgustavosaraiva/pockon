import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router/dom";
import { Toaster } from "@/components/ui/sonner";
import { makeClient } from "@/lib/queries";
import { makeRouter } from "@/router";

// Made once, outside React: the data and the address outlive every render.
export function makeDashboard() {
  const client = makeClient();
  return { client, router: makeRouter(client) };
}

export function App({ client, router }: ReturnType<typeof makeDashboard>) {
  return (
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
      <Toaster />
    </QueryClientProvider>
  );
}
