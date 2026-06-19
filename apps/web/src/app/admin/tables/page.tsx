/**
 * PokerTable CRUD. The operator can add a new stake by filling the
 * top form, or pause/close any existing table inline. Game rules and
 * variants live in code — this page only edits stakes / rake / seats.
 */
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";
import { upsertTableAction, setTableStatusAction } from "@/lib/catalog-actions";

export default async function TablesAdminPage() {
  const tables = await prisma.pokerTable.findMany({ orderBy: [{ game: "asc" }, { bigBlindMinor: "asc" }] });

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Tables</h1>
      <p className="mt-1 text-sm text-text-mid">
        Cash-game tables for Hold'em / Omaha / Stud. Rake is in basis points (500 = 5%); cap is per pot.
      </p>

      <details open className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
        <summary className="cursor-pointer font-display text-lg text-text-hi">+ New table</summary>
        <form action={upsertTableAction} className="mt-4 grid gap-3 md:grid-cols-3">
          <Field name="name"  label="Name" placeholder="Hold'em $1/$2" />
          <Select name="game" label="Game" options={[["HOLDEM", "Texas Hold'em"], ["OMAHA", "Pot-Limit Omaha"], ["STUD", "7-Card Stud"]]} />
          <Field name="seats" label="Seats" type="number" min={2} max={9} defaultValue="9" />
          <Field name="sb" label={`Small blind (${brand.currency.symbol})`} placeholder="1.00" />
          <Field name="bb" label={`Big blind (${brand.currency.symbol})`}   placeholder="2.00" />
          <Field name="rakeBp" label="Rake (bp; 500 = 5%)" type="number" min={0} max={1000} defaultValue="500" />
          <Field name="min" label={`Min buy-in (${brand.currency.symbol})`}  placeholder="40.00" />
          <Field name="max" label={`Max buy-in (${brand.currency.symbol})`}  placeholder="400.00" />
          <Field name="rakeCap" label={`Rake cap (${brand.currency.symbol})`} placeholder="3.00" />
          <div className="md:col-span-3 flex justify-end">
            <button className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">Create</button>
          </div>
        </form>
      </details>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">Name</th>
            <th className="px-3 py-2">Game</th>
            <th className="px-3 py-2 text-right">SB / BB</th>
            <th className="px-3 py-2 text-right">Buy-in</th>
            <th className="px-3 py-2 text-right">Rake</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2 text-right">Actions</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {tables.length === 0 ? (
            <tr><td colSpan={7} className="px-3 py-6 text-center text-text-lo">No tables yet.</td></tr>
          ) : tables.map((t) => (
            <tr key={t.id} className="border-t border-surface-3">
              <td className="px-3 py-2">{t.name}</td>
              <td className="px-3 py-2">{t.game}</td>
              <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(t.smallBlindMinor)} / {brand.formatMoney(t.bigBlindMinor)}</td>
              <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(t.minBuyInMinor)} – {brand.formatMoney(t.maxBuyInMinor)}</td>
              <td className="px-3 py-2 text-right font-mono">{(t.rakePercent / 100).toFixed(2)}% / {brand.formatMoney(t.rakeCapMinor)}</td>
              <td className={`px-3 py-2 ${t.status === "OPEN" ? "text-win" : t.status === "PAUSED" ? "text-warn" : "text-loss"}`}>{t.status}</td>
              <td className="px-3 py-2">
                <form action={setTableStatusAction} className="flex justify-end gap-2">
                  <input type="hidden" name="id" value={t.id} />
                  {t.status !== "OPEN"   && <button name="status" value="OPEN"   className="rounded border border-win/40 px-2 py-1 text-xs text-win hover:bg-win/10">Open</button>}
                  {t.status !== "PAUSED" && <button name="status" value="PAUSED" className="rounded border border-warn/40 px-2 py-1 text-xs text-warn hover:bg-warn/10">Pause</button>}
                  {t.status !== "CLOSED" && <button name="status" value="CLOSED" className="rounded border border-loss/40 px-2 py-1 text-xs text-loss hover:bg-loss/10">Close</button>}
                </form>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Field({
  name, label, type = "text", placeholder, min, max, defaultValue,
}: { name: string; label: string; type?: string; placeholder?: string; min?: number; max?: number; defaultValue?: string }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-text-lo">{label}</span>
      <input
        name={name} type={type} placeholder={placeholder} min={min} max={max} defaultValue={defaultValue}
        required
        className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none"
      />
    </label>
  );
}
function Select({ name, label, options }: { name: string; label: string; options: Array<[string, string]> }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs text-text-lo">{label}</span>
      <select name={name} className="w-full rounded-md border border-surface-3 bg-surface-2 px-3 py-2 text-text-hi focus:border-brand-500 focus:outline-none">
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
