import { useRef, useState } from "react";
import { priceLabel, serviceCategories, useApiData } from "./api-client.js";
import { getWilayaName } from "./data/algerian-wilayas.js";
import { ClientProfile, clientTypes } from "./ProfessionalClients.jsx";
import ReportPeriod, { currentReportPeriod } from "./ReportPeriod.jsx";

const views = { ranking: "100 meilleurs clients", new: "Nouveaux clients", frequency: "Fréquences globales", locations: "Par wilaya" };
const metrics = { total: "Dépense globale", services: "Dépense prestations", products: "Dépense produits", visits: "Fréquence" };
const sources = { all: "Tous", online: "En ligne", salon: "En salon", unknown: "Origine inconnue" };
const categories = Object.fromEntries(serviceCategories);
const dateLabel = (date) => date.slice(0, 10).split("-").reverse().join("/");

function Choices({ label, options, value, onChange }) {
  return <div role="group" aria-label={label} className="photo-tabs">
    {Object.entries(options).map(([key, name]) => <button key={key} type="button" aria-pressed={value === key}
      onClick={() => onChange(key)}>{name}</button>)}
  </div>;
}

function ClientLink({ row, onOpen }) {
  return <button className="inline-link" type="button" onClick={() => onOpen(row.id)}>
    {row.first_name} {row.last_name}
  </button>;
}

function Ranking({ rows, metric, onOpen }) {
  const [sort, setSort] = useState({ key: "amount", ascending: false });
  const list = rows.map((row, index) => ({ ...row, rank: index + 1 }));
  list.sort((a, b) => {
    const result = sort.key === "amount" ? a.amount - b.amount
      : `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, "fr");
    return sort.ascending ? result : -result;
  });
  function heading(key, label) {
    const active = sort.key === key;
    return <th scope="col" aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}>
      <button type="button" onClick={() => setSort({ key, ascending: active ? !sort.ascending : key === "name" })}>
        {label} <span aria-hidden="true">{active ? (sort.ascending ? "↑" : "↓") : "↕"}</span>
      </button>
    </th>;
  }
  return <table className="client-ranking">
    <thead><tr><th scope="col">Rang</th>{heading("name", "Client")}{heading("amount", metric === "visits" ? "Jours de visite" : metrics[metric])}</tr></thead>
    <tbody>{list.map((row) => <tr key={row.id}>
      <td>{row.rank}</td>
      <th scope="row"><ClientLink row={row} onOpen={onOpen} /></th>
      <td>{metric === "visits" ? row.amount : priceLabel(row.amount)}</td>
    </tr>)}</tbody>
  </table>;
}

function NewClients({ data, page, setPage, onOpen }) {
  return <>
    <p role="status">{data.total} {data.total === 1 ? "nouveau client" : "nouveaux clients"} · Page {page}</p>
    <table className="client-new">
      <thead><tr><th scope="col">Client</th><th scope="col">Premier RDV</th><th scope="col">Origine</th><th scope="col">Compte en ligne créé le</th></tr></thead>
      <tbody>{data.rows.map((row) => <tr key={row.id}>
        <th scope="row"><ClientLink row={row} onOpen={onOpen} /></th>
        <td><span>Premier RDV</span>{dateLabel(row.starts_at)}</td>
        <td><span>Origine</span>{sources[row.booking_source ?? "unknown"]}</td>
        <td><span>Compte en ligne créé le</span>{row.account_created ? dateLabel(row.account_created) : "—"}</td>
      </tr>)}</tbody>
    </table>
    {(page > 1 || data.hasMore) && <nav className="pagination" aria-label="Pages des nouveaux clients">
      {page > 1 && <button type="button" className="admin-nav-link" onClick={() => setPage(page - 1)}>Précédent</button>}
      {data.hasMore && <button type="button" className="admin-nav-link" onClick={() => setPage(page + 1)}>Suivant</button>}
    </nav>}
  </>;
}

function Frequencies({ rows }) {
  const columns = [["total", "Total"], ...Object.entries(clientTypes).map(([key, name]) => [key, `${name}s`]), ["unknown", "Non défini"]];
  return <table className="client-frequencies">
    <thead><tr><th scope="col">Catégorie de prestation</th>{columns.map(([key, label]) => <th key={key} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row) => <tr key={row.category}>
      <th scope="row">{row.category === "all" ? "Toutes prestations" : categories[row.category]}</th>
      {columns.map(([key, label]) => <td key={key}><span>{label}</span>
        {row[key] == null ? "—" : `${row[key].toLocaleString("fr-FR")} j`}</td>)}
    </tr>)}</tbody>
  </table>;
}

function Locations({ data }) {
  return <table className="client-locations">
    <thead><tr><th scope="col">Wilaya</th><th scope="col">Clients</th><th scope="col">Part</th></tr></thead>
    <tbody>{data.rows.map(({ wilaya, clients }) => <tr key={wilaya ?? "unknown"}>
      <th scope="row">{wilaya ? getWilayaName(wilaya) : "Non renseignée"}</th>
      <td>{clients}</td>
      <td>{(clients / data.total).toLocaleString("fr-FR", { style: "percent", maximumFractionDigits: 1 })}</td>
    </tr>)}</tbody>
    <tfoot><tr><th scope="row">Total</th><td>{data.total}</td><td>100 %</td></tr></tfoot>
  </table>;
}

export default function ClientStatistics({ csrfToken, clientEditor, onBook }) {
  const [period, setPeriod] = useState(() => currentReportPeriod("year"));
  const [view, setView] = useState("ranking");
  const [metric, setMetric] = useState("total");
  const [source, setSource] = useState("all");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [clientId, setClientId] = useState(null);
  const profile = useRef(null);
  const params = new URLSearchParams({ view, ...period });
  if (view === "ranking") params.set("metric", metric);
  if (view === "new") { params.set("source", source); params.set("page", page); }
  const { data, error } = useApiData(`professional-client-statistics.php?${params}`, revision);
  const visits = view === "locations" || view === "frequency" || (view === "ranking" && metric === "visits");

  function openClient(id) {
    setClientId(id);
    profile.current.showModal();
  }

  function closeClient() {
    if (clientEditor.canLeave()) {
      profile.current.close();
      setClientId(null);
    } else if (!profile.current.open) {
      // A native back action can close the dialog without a cancelable event.
      profile.current.showModal();
    }
  }

  return <section className="client-card client-statistics">
    <Choices label="Statistiques clients" options={views} value={view} onChange={(key) => { setView(key); setPage(1); }} />
    <ReportPeriod period={period} onApply={(value) => { setPeriod(value); setPage(1); setRevision(revision + 1); }} />
    {view === "ranking" && <Choices label="Classement par" options={metrics} value={metric} onChange={setMetric} />}
    {view === "new" && <Choices label="Origine du premier rendez-vous" options={sources} value={source}
      onChange={(key) => { setSource(key); setPage(1); }} />}
    <h2>{views[view]} · {dateLabel(period.from)} – {dateLabel(period.to)}</h2>
    <p className="field-hint">
      {visits && "Une visite par jour et par fiche, pour les rendez-vous terminés avec vente non annulée. "}
      {view === "ranking" && !visits && "Ventes non annulées enregistrées sur la période et liées à un rendez-vous. Les tickets sans rendez-vous ne sont attribués à aucun client."}
      {view === "new" && "Date et origine du premier rendez-vous confirmé au salon, même sans vente. Les fiches fusionnées comptent pour un seul client. Les rendez-vous annulés et les absences sont exclus."}
      {view === "frequency" && "Délai moyen entre deux jours de visite sur la période, selon les catégories actuelles de prestations. Chaque intervalle compte une fois. Sans retour : —."}
      {view === "locations" && "Chaque client compte une seule fois, selon la wilaya de résidence renseignée sur sa fiche principale."}
    </p>
    {error && <p className="form-message form-error" role="alert">{error} <button type="button" className="admin-nav-link"
      onClick={() => setRevision(revision + 1)}>Réessayer</button></p>}
    {!data && !error && <p role="status">Calcul des statistiques…</p>}
    {data?.rows.length === 0 && <p role="status">{view === "ranking" && metric === "products"
      ? "Aucune vente de produits liée à un rendez-vous sur cette période." : "Aucun résultat sur cette période."}</p>}
    {data?.rows.length > 0 && view === "ranking" && <Ranking rows={data.rows} metric={metric} onOpen={openClient} />}
    {data && view === "new" && (data.rows.length > 0 || page > 1) && <NewClients data={data} page={page} setPage={setPage} onOpen={openClient} />}
    {data?.rows.length > 0 && view === "frequency" && <Frequencies rows={data.rows} />}
    {data?.rows.length > 0 && view === "locations" && <Locations data={data} />}
    <dialog ref={profile} className="statistics-profile" aria-label="Fiche client"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        closeClient();
      }}
      onClose={(event) => { if (!event.currentTarget.open && clientId !== null) closeClient(); }}>
      <button type="button" className="admin-nav-link" onClick={closeClient}>← Retour aux statistiques</button>
      {clientId && <ClientProfile key={clientId} clientId={clientId} csrfToken={csrfToken} clientEditor={clientEditor} onBook={onBook} />}
    </dialog>
  </section>;
}
