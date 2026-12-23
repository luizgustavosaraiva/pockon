// Keeps a screen that failed from taking the whole dashboard with it: it says so in its place, and the menu stays.
import { TriangleAlert } from "lucide-react";
import { Component, type ReactNode } from "react";
import { Empty } from "@/components/page";
import { Button } from "@/components/ui/button";

export class Guard extends Component<{ children: ReactNode }, { failed: string | null }> {
  state = { failed: null };
  static getDerivedStateFromError(e: unknown) {
    return { failed: e instanceof Error ? e.message : String(e) };
  }
  render() {
    if (this.state.failed === null) return this.props.children;
    return (
      <main className="mx-auto w-full max-w-5xl px-4 pt-6 pb-16 sm:px-8 sm:pt-8">
        <Empty icon={TriangleAlert} title="Esta tela falhou" text="O resto do painel continua funcionando. Tente de novo ou abra outra tela pelo menu.">
          <code className="max-w-full text-xs break-words text-silver">{this.state.failed}</code>
          <Button onClick={() => this.setState({ failed: null })}>Tentar de novo</Button>
        </Empty>
      </main>
    );
  }
}
