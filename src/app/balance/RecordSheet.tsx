"use client";

import { MoneyInput } from "../MoneyInput";
import { useState } from "react";
import { motion } from "motion/react";
import { Sheet, SheetClose, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input as KitInput } from "@/components/ui/input";
import { DatePicker } from "@/components/ui/date-picker";
import { cn } from "@/lib/cn";
import { PURPOSES } from "@/lib/ledger";
import { FileUpload } from "../files/FileUpload";
import { addEntry } from "./actions";

type Party = { id: number; name: string };

const HINT: Record<(typeof PURPOSES)[number], string> = {
  Payment: "Money sent",
  Rent: "Shared space",
  Return: "Goods sent back",
  Refund: "Money back to a buyer",
  Shipping: "Freight or postage",
  Other: "Say what below",
};

/**
 * Record payment: one button, a panel that slides up. Pick who it is from and
 * who it is to (two chips and a swap), what it is for, the amount and date.
 * Which way the balance moves follows from the two companies, so it is never
 * asked. Works the same whoever is signed in.
 */
export function RecordSheet({
  parties,
  today,
}: {
  parties: [Party, Party];
  today: string;
}) {
  const [from, setFrom] = useState(parties[0]);
  const to = from.id === parties[0].id ? parties[1] : parties[0];
  const [purpose, setPurpose] = useState<(typeof PURPOSES)[number]>("Payment");
  const [share, setShare] = useState("50");
  // parties is [seller, supplier]. The balance is what the seller owes the supplier.
  const [seller, supplier] = parties;
  const effect =
    purpose === "Payment"
      ? from.id === seller.id
        ? `${seller.name} paid ${supplier.name}. Lowers what ${seller.name} owes.`
        : `${supplier.name} paid ${seller.name}. ${seller.name} keeps it back, so it lowers what ${seller.name} owes.`
      : from.id === supplier.id
        ? `${supplier.name} owes ${seller.name} this. ${seller.name} keeps it back, so it lowers what ${seller.name} owes.`
        : `${seller.name} owes ${supplier.name} this. Raises what ${seller.name} owes.`;
  const [dates, setDates] = useState(false);

  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button size="lg" className="w-full sm:w-auto">
          <span aria-hidden className="text-xl leading-none">
            +
          </span>
          Record payment
        </Button>
      </SheetTrigger>
      <SheetContent title="Record payment">
                <div className="overflow-y-auto p-5 pb-8 sm:p-6">
                  <div className="mb-5 flex items-center justify-between">
                    <h2 className="text-lg font-semibold">Record payment</h2>
                    <SheetClose asChild>
                      <Button variant="ghost" size="sm">
                        Close
                      </Button>
                    </SheetClose>
                  </div>

                  <form action={addEntry} className="flex flex-col gap-5">
                    <input type="hidden" name="from_company" value={from.id} />
                    <input type="hidden" name="to_company" value={to.id} />
                    <input type="hidden" name="purpose" value={purpose} />

                    {purpose !== "Refund" && (
                    <div>
                      <div className="mb-2 text-sm font-medium text-muted">
                        Who to who
                      </div>
                      <div className="flex items-stretch gap-2">
                        <Chip label="From" name={from.name} />
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          aria-label="Swap who it is from and who it is to"
                          onClick={() => setFrom(to)}
                          className="h-auto w-11 shrink-0 rounded-2xl text-lg font-normal"
                        >
                          <motion.span
                            key={from.id}
                            initial={{ rotate: -180 }}
                            animate={{ rotate: 0 }}
                            transition={{ duration: 0.3 }}
                          >
                            ⇄
                          </motion.span>
                        </Button>
                        <Chip label="To" name={to.name} />
                      </div>
                      <p className="mt-2 text-xs text-muted">{effect}</p>
                    </div>
                    )}

                    <div>
                      <div className="mb-2 text-sm font-medium text-muted">
                        What it is for
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {PURPOSES.map((p) => (
                          <Button
                            key={p}
                            type="button"
                            variant={purpose === p ? "default" : "outline"}
                            onClick={() => setPurpose(p)}
                            aria-pressed={purpose === p}
                            className={cn(
                              "h-auto flex-col items-stretch gap-0 whitespace-normal rounded-2xl border px-2 py-2.5 text-left font-normal",
                              purpose === p && "border-ink",
                            )}
                          >
                            <span className="block text-sm font-semibold">
                              {p}
                            </span>
                            <span
                              className={`block text-[11px] leading-tight ${purpose === p ? "text-white/70" : "text-muted"}`}
                            >
                              {HINT[p]}
                            </span>
                          </Button>
                        ))}
                      </div>
                    </div>

                    {purpose === "Refund" && (
                      <div>
                        <div className="mb-2 text-sm font-medium text-muted">How much of the refund is {supplier.name}&apos;s?</div>
                        <div className="flex flex-wrap items-center gap-2">
                          {["50", "100", "0"].map((v) => (
                            <Button
                              key={v}
                              type="button"
                              variant={share === v ? "default" : "outline"}
                              size="sm"
                              onClick={() => setShare(v)}
                              aria-pressed={share === v}
                              className={cn("min-h-10 border-2", share === v ? "border-ink" : "border-line")}
                            >
                              {v}%
                            </Button>
                          ))}
                          <label className="flex items-center gap-1 text-sm text-muted">
                            or
                            <KitInput
                              inputMode="numeric"
                              value={share}
                              onChange={(e) => setShare(e.target.value.replace(/\D/g, "").slice(0, 3))}
                              className="min-h-10 w-16 px-2 text-center"
                              aria-label="Percent that is ours"
                            />
                            %
                          </label>
                        </div>
                        <input type="hidden" name="share_pct" value={share} />
                        <p className="mt-2 text-xs text-muted">
                          Enter the whole refund below. {seller.name} gave it back to the buyer; {supplier.name}&apos;s {share || 0}% comes off
                          what {seller.name} owes. The seller&apos;s statements split refunds 50/50.
                        </p>
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-3">
                      <label className="col-span-2 flex flex-col gap-1">
                        <span className="text-sm font-medium text-muted">
                          {purpose === "Refund" ? "Whole refund" : "Amount"}
                        </span>
                        <span className="flex items-center rounded-2xl border border-line px-4 focus-within:border-ink">
                          <span className="text-2xl text-muted">$</span>
                          <MoneyInput
                            name="amount"
                            required
                            placeholder="0.00"
                            className="min-h-14 w-full min-w-0 bg-transparent px-2 text-2xl font-semibold tabular-nums outline-none"
                          />
                        </span>
                      </label>
                      <Input
                        label="Date"
                        name="on"
                        type="date"
                        defaultValue={today}
                        required
                      />
                      <Input
                        label="Confirmation (optional)"
                        name="confirmation"
                      />
                      <div className="col-span-2">
                        <Input
                          label={
                            purpose === "Other"
                              ? "What it is for"
                              : "Note (optional)"
                          }
                          name="note"
                          required={purpose === "Other"}
                        />
                      </div>
                      {dates ? (
                        <>
                          <Input
                            label="Covers from"
                            name="period_from"
                            type="date"
                          />
                          <Input
                            label="Covers to"
                            name="period_to"
                            type="date"
                          />
                        </>
                      ) : (
                        <Button
                          type="button"
                          variant="link"
                          onClick={() => setDates(true)}
                          className="col-span-2 min-h-0 justify-start font-medium"
                        >
                          + Dates it covers (rent for a month)
                        </Button>
                      )}
                      <div className="col-span-2">
                        <FileUpload label="Proof, PDF or photo (optional)" />
                      </div>
                    </div>

                    <Button size="lg">Save</Button>
                  </form>
                </div>
      </SheetContent>
    </Sheet>
  );
}

function Chip({ label, name }: { label: string; name: string }) {
  return (
    <motion.div
      key={name}
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="min-w-0 flex-1 rounded-2xl bg-ground px-3 py-2.5"
    >
      <div className="text-[11px] font-medium uppercase tracking-wide text-muted">
        {label}
      </div>
      <div className="text-sm font-semibold leading-tight">{name}</div>
    </motion.div>
  );
}

/** A labelled field from the kit; a date gets the calendar picker. */
function Input({
  label,
  name,
  type = "text",
  defaultValue,
  required,
}: {
  label: string;
  name: string;
  type?: string;
  defaultValue?: string;
  required?: boolean;
}) {
  return (
    <label className="flex min-w-0 flex-col gap-1">
      <span className="text-sm font-medium text-muted">{label}</span>
      {type === "date" ? (
        <DatePicker name={name} defaultValue={defaultValue} required={required} clearable={!required} />
      ) : (
        <KitInput name={name} type={type} defaultValue={defaultValue} required={required} />
      )}
    </label>
  );
}
