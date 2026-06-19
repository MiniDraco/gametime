/**
 * SlotMachine catalogue. The reels + paytable live in the certified
 * game-server module (apps/game-server/src/games/slots/reels.ts) — this
 * page only edits stakes and which engine each machine uses.
 *
 * RTP is informational here (must match the certified maths). Operator can
 * set per-machine min/max bet.
 */
import { brand } from "@gametime/branding";
import { prisma } from "@/lib/prisma";
import { upsertSlotMachineAction } from "@/lib/catalog-actions";

export default async function SlotsAdminPage() {
  const machines = await prisma.slotMachine.findMany({ orderBy: { name: "asc" } });

  return (
    <div>
      <h1 className="font-display text-2xl text-text-hi">Slot machines</h1>
      <p className="mt-1 text-sm text-text-mid">
        Reels + paytable belong to the certified game module. This page tracks the catalogue of machines and their stakes.
      </p>

      <details open className="mt-6 rounded-lg border border-surface-3 bg-surface-1 p-5">
        <summary className="cursor-pointer font-display text-lg text-text-hi">+ New machine</summary>
        <form action={upsertSlotMachineAction} className="mt-4 grid gap-3 md:grid-cols-2">
          <Field name="name" label="Name" placeholder="Classic Reels" />
          <Field name="engine" label="Engine ID" defaultValue="classic-v1" />
          <Field name="rtpBp" label="RTP (basis points; 9650 = 96.50%)" type="number" min={8000} max={9999} defaultValue="9650" />
          <label className="flex items-end gap-2 text-sm text-text-mid">
            <input type="checkbox" name="enabled" defaultChecked />
            Enabled
          </label>
          <Field name="minBet" label={`Min bet (${brand.currency.symbol})`} placeholder="0.10" />
          <Field name="maxBet" label={`Max bet (${brand.currency.symbol})`} placeholder="50.00" />
          <div className="md:col-span-2 flex justify-end">
            <button className="rounded-md bg-brand-500 px-5 py-2 font-medium text-ink hover:bg-brand-400">Create</button>
          </div>
        </form>
      </details>

      <table className="mt-6 w-full overflow-hidden rounded-lg border border-surface-3 text-sm">
        <thead className="bg-surface-2 text-left text-text-mid">
          <tr>
            <th className="px-3 py-2">Name</th>
            <th className="px-3 py-2">Engine</th>
            <th className="px-3 py-2 text-right">RTP</th>
            <th className="px-3 py-2 text-right">Min / max bet</th>
            <th className="px-3 py-2">Enabled</th>
          </tr>
        </thead>
        <tbody className="bg-surface-1 text-text-hi">
          {machines.length === 0 ? (
            <tr><td colSpan={5} className="px-3 py-6 text-center text-text-lo">No machines yet.</td></tr>
          ) : machines.map((m) => (
            <tr key={m.id} className="border-t border-surface-3">
              <td className="px-3 py-2">{m.name}</td>
              <td className="px-3 py-2 font-mono text-xs text-text-mid">
                {(m.configJson as { engine?: string } | null)?.engine ?? "—"}
              </td>
              <td className="px-3 py-2 text-right font-mono">{(m.rtpBp / 100).toFixed(2)}%</td>
              <td className="px-3 py-2 text-right font-mono">{brand.formatMoney(m.minBetMinor)} – {brand.formatMoney(m.maxBetMinor)}</td>
              <td className={`px-3 py-2 ${m.enabled ? "text-win" : "text-text-lo"}`}>{m.enabled ? "yes" : "no"}</td>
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
