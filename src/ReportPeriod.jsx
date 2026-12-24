import { useState } from "react";
import { algerianDate } from "./api-client.js";

export function currentReportPeriod(unit) {
  const today = algerianDate();
  let from = today;
  if (unit === "week") {
    const monday = new Date(`${today}T12:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    from = monday.toISOString().slice(0, 10);
  } else if (unit === "month") from = `${today.slice(0, 7)}-01`;
  else if (unit === "year") from = `${today.slice(0, 4)}-01-01`;
  return { from, to: today };
}

export default function ReportPeriod({ period, onApply, presets = true }) {
  const [dates, setDates] = useState(period);
  return <>
    {presets && <div className="booking-toolbar" role="group" aria-label="Période en cours">
      {[["day", "Jour"], ["week", "Semaine"], ["month", "Mois"], ["year", "Année"]].map(([unit, label]) => (
        <button className="admin-nav-link" key={unit} type="button" onClick={() => {
          const next = currentReportPeriod(unit);
          setDates(next);
          onApply(next);
        }}>{label}</button>
      ))}
    </div>}
    <form className="booking-toolbar" onSubmit={(event) => {
      event.preventDefault();
      const fields = new FormData(event.currentTarget);
      onApply({ from: fields.get("from"), to: fields.get("to") });
    }}>
      <label>Du<input name="from" type="date" required max={algerianDate()} value={dates.from} onChange={(event) => setDates({ ...dates, from: event.target.value })} /></label>
      <label>Au<input name="to" type="date" required max={algerianDate()} value={dates.to} onChange={(event) => setDates({ ...dates, to: event.target.value })} /></label>
      <button className="admin-nav-link" type="submit">Afficher la période</button>
    </form>
  </>;
}
