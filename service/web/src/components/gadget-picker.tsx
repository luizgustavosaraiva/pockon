// Which gadgets an agent or a key reaches: one, some or all. "All" is a choice of its own, as it takes in the gadgets
// added later; ticking each one by hand does not.
import { ChevronsUpDown } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export type Gadget = { id: string; name: string; online: boolean };
export type Choice = string[] | null; // ids, or null for all

// The names a choice stands for, as one line.
export function choiceText(choice: Choice, gadgets: Gadget[]) {
  if (!choice) return "todos os gadgets";
  return gadgets.filter((g) => choice.includes(g.id)).map((g) => g.name).join(", ") || "nenhum gadget";
}

export function GadgetPicker({
  id,
  gadgets,
  value,
  onChange,
}: {
  id: string;
  gadgets: Gadget[];
  value: Choice;
  onChange: (v: Choice) => void;
}) {
  const [open, setOpen] = useState(false);
  const has = (g: Gadget) => !value || value.includes(g.id);
  const toggle = (g: Gadget) =>
    onChange(has(g) ? (value ?? gadgets.map((x) => x.id)).filter((x) => x !== g.id) : [...(value ?? []), g.id]);
  const picked = value ? gadgets.filter(has) : [];

  return (
    <Popover open={open} onOpenChange={setOpen} modal>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="secondary"
          role="combobox"
          aria-expanded={open}
          className="h-auto min-h-10 w-full justify-between px-3 font-normal whitespace-normal"
        >
          <span className="flex min-w-0 flex-wrap gap-1.5">
            {!value ? (
              "Todos os gadgets"
            ) : picked.length ? (
              picked.map((g) => (
                <Badge key={g.id} className="notch-sm max-w-full rounded-none">
                  <span className="truncate">{g.name}</span>
                </Badge>
              ))
            ) : (
              <span className="text-silver">Escolha os gadgets</span>
            )}
          </span>
          <ChevronsUpDown className="text-silver" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) p-0">
        <Command>
          {gadgets.length > 5 && <CommandInput placeholder="Procurar gadget" />}
          <CommandList>
            <CommandEmpty>Nenhum gadget com esse nome.</CommandEmpty>
            <CommandGroup>
              <CommandItem value="todos os gadgets" aria-checked={!value} onSelect={() => onChange(value ? null : [])} className="gap-3 py-2.5">
                <Tick checked={value ? (picked.length ? "indeterminate" : false) : true} />
                <span>
                  Todos
                  <span className="block text-xs text-silver">Inclui os que você adicionar depois.</span>
                </span>
              </CommandItem>
            </CommandGroup>
            {gadgets.length > 0 && <CommandSeparator />}
            <CommandGroup>
              {gadgets.map((g) => (
                <CommandItem key={g.id} value={g.id} keywords={[g.name]} aria-checked={has(g)} onSelect={() => toggle(g)} className="gap-3 py-2.5">
                  <Tick checked={has(g)} />
                  <span className="min-w-0 flex-1 truncate">{g.name}</span>
                  <span className="text-xs text-silver">{g.online ? "online" : "offline"}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// The row is what is clicked; the box only shows.
function Tick({ checked }: { checked: boolean | "indeterminate" }) {
  return <Checkbox checked={checked} tabIndex={-1} aria-hidden className="pointer-events-none" />;
}
