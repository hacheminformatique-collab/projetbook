import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiRequest, appointmentDate, priceLabel, serviceCategories } from "./api-client.js";

const modes = {
  add: ["Augmenter en DA", "delta", 1],
  subtract: ["Diminuer en DA", "delta", -1],
  increase: ["Augmenter en %", "percent", 1],
  decrease: ["Diminuer en %", "percent", -1],
  set: ["Fixer un tarif en DA", "set", 1],
};

function adjustment({ operation, amount }) {
  if (operation === "edit") return "Modification individuelle";
  if (operation === "set") return `Tarif fixé à ${priceLabel(amount)}`;
  const value = operation === "percent" ? `${(amount / 100).toLocaleString("fr-DZ")} %` : priceLabel(amount);
  return `${amount > 0 ? "+" : ""}${value}`;
}

function PriceLines({ changes }) {
  return <ul className="price-lines">
    {changes.map((item) => <li key={item.id}>
      <span>{item.name}{item.active === false && <small> · Masquée</small>}</span>
      <span>{priceLabel(item.oldPrice)} → <strong>{priceLabel(item.newPrice)}</strong></span>
    </li>)}
  </ul>;
}

function PriceHistory() {
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    setError("");
    apiRequest(`professional-services.php?view=history&page=${page}`, { signal: controller.signal })
      .then((data) => {
        if (!Array.isArray(data?.history)) throw new Error("Historique des tarifs indisponible. Vérifiez la mise à jour de l’API.");
        if (!controller.signal.aborted) setResult(data);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [page, revision]);
  return <>
    {error && <p role="alert" className="form-message form-error">{error} <button className="admin-nav-link" type="button"
      onClick={() => setRevision((value) => value + 1)}>Réessayer</button></p>}
    {!result && !error && <p role="status">Chargement de l’historique…</p>}
    {result?.history.length === 0 && <p>Aucune modification de tarif enregistrée.</p>}
    {result?.history.map((batch) => <details key={batch.id} className="price-history-item">
      <summary>{appointmentDate(batch.changedAt)} · {adjustment(batch)} · {batch.changes.length} {batch.changes.length > 1 ? "prestations" : "prestation"}</summary>
      <PriceLines changes={batch.changes} />
    </details>)}
    {(page > 1 || result?.hasMore) && <nav className="pagination" aria-label="Pages de l’historique des tarifs">
      {page > 1 && <button type="button" className="admin-nav-link" onClick={() => setPage(page - 1)}>Précédent</button>}
      {result?.hasMore && <button type="button" className="admin-nav-link" onClick={() => setPage(page + 1)}>Suivant</button>}
    </nav>}
  </>;
}

function PriceEditor({ services, csrfToken, busy, setBusy, onUpdate }) {
  const [category, setCategory] = useState("");
  const [query, setQuery] = useState("");
  const [includeHidden, setIncludeHidden] = useState(false);
  const [ids, setIds] = useState([]);
  const [mode, setMode] = useState("add");
  const [value, setValue] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState(null);
  const [stale, setStale] = useState(false);
  const focusTarget = useRef(null);
  const [, operation, sign] = modes[mode];
  const percent = operation === "percent";
  const filtered = services.filter((service) => (includeHidden || Number(service.is_active))
    && (!category || category === service.category) && service.name.toLowerCase().includes(query.trim().toLowerCase()));
  const shownIds = filtered.map((service) => service.id);
  const selected = services.filter((service) => ids.includes(service.id));
  const shownCount = shownIds.filter((id) => ids.includes(id)).length;
  const pending = preview && error && (!error.status || error.status >= 500);

  useLayoutEffect(() => { focusTarget.current?.focus(); }, [preview]);

  async function prepare(event) {
    event.preventDefault();
    if (!ids.length || busy || stale) return;
    setError(null);
    setBusy(true);
    const request = {
      operation, amount: sign * Math.round(Number(value) * (percent ? 100 : 1)),
      items: selected.map((service) => ({ id: service.id, version: service.catalog_version })),
    };
    try {
      const { changes } = await apiRequest("professional-services.php", { csrfToken, body: { action: "preview_prices", ...request } });
      if (!Array.isArray(changes) || !changes.length) throw new Error("Aperçu des tarifs indisponible. Vérifiez la mise à jour de l’API.");
      setPreview({ request: { ...request, requestKey: crypto.randomUUID() }, changes });
    } catch (cause) {
      setError(cause);
      setStale(cause.status === 409);
    } finally { setBusy(false); }
  }

  async function applyOrReload() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await apiRequest("professional-services.php", stale ? {} : {
        csrfToken, body: { action: "apply_prices", ...preview.request },
      });
      if (!Array.isArray(result?.services)) throw new Error("Le serveur n’a pas renvoyé le catalogue.");
      onUpdate(result.services, stale ? "Catalogue actualisé. Préparez un nouvel aperçu."
        : `${preview.changes.length} ${preview.changes.length > 1 ? "tarifs modifiés" : "tarif modifié"}. Les rendez-vous déjà pris gardent leur tarif.`);
    } catch (cause) {
      setError(cause);
      if (cause.status === 409) setStale(true);
    } finally { setBusy(false); }
  }

  return <>
    {preview ? <>
      <h4 ref={focusTarget} tabIndex={-1}>Aperçu · {adjustment(preview.request)}</h4>
      <p>Vérifiez les anciens et nouveaux tarifs. Les rendez-vous déjà pris gardent leur tarif.</p>
      <PriceLines changes={preview.changes} />
      {preview.changes.length < ids.length && <p className="field-hint">
        Sans changement après arrondi : {ids.length - preview.changes.length}. Seuls les prix modifiés sont affichés.
      </p>}
    </> : <form className="auth-form price-form" onSubmit={prepare}>
      <fieldset className="form-fieldset" disabled={busy || stale}>
        <div className="auth-grid">
          <label>Catégorie<select ref={focusTarget} value={category} onChange={(event) => setCategory(event.target.value)}>
            <option value="">Toutes les catégories</option>
            {serviceCategories.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <label>Rechercher une prestation<input type="search" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        </div>
        <label className="checkbox-label"><input type="checkbox" checked={includeHidden} onChange={(event) => {
          setIncludeHidden(event.target.checked);
          if (!event.target.checked) setIds(selected.filter((s) => Number(s.is_active)).map((s) => s.id));
        }} />Inclure aussi les prestations masquées</label>
        <div>
          <label className="checkbox-label"><input type="checkbox" disabled={!filtered.length}
            checked={!!filtered.length && shownCount === filtered.length}
            ref={(input) => { if (input) input.indeterminate = shownCount > 0 && shownCount < filtered.length; }}
            onChange={(event) => setIds(event.target.checked
              ? [...new Set([...ids, ...shownIds])] : ids.filter((id) => !shownIds.includes(id)))} />
            Tout sélectionner dans les résultats ({filtered.length})</label>
          <div className="price-options">
            {filtered.map((service) => <label className="checkbox-label" key={service.id}>
              <input type="checkbox" value={service.id} name="priceService" checked={ids.includes(service.id)}
                onChange={(event) => setIds(event.target.checked ? [...ids, service.id] : ids.filter((id) => id !== service.id))} />
              <span>{service.name}{!Number(service.is_active) && " · Masquée"}</span>
              <span>{priceLabel(service.price_dzd)}</span>
            </label>)}
            {!filtered.length && <p>Aucune prestation pour ces filtres.</p>}
          </div>
          <p className="field-hint" role="status">Sélection : {ids.length}{ids.length > shownCount && ` (dont ${ids.length - shownCount} hors filtre)`}</p>
        </div>
        <div className="auth-grid">
          <label>Modification<select value={mode} onChange={(event) => { setMode(event.target.value); setValue(""); }}>
            {Object.entries(modes).map(([id, [label]]) => <option value={id} key={id}>{label}</option>)}
          </select></label>
          <label>{percent ? "Pourcentage (%)" : "Montant (DA)"}
            <input type="number" required min={percent ? 0.01 : mode === "set" ? 0 : 1} max={mode === "decrease" ? 100 : 10000000}
              step={percent ? 0.01 : 1} value={value} onChange={(event) => setValue(event.target.value)} />
          </label>
        </div>
        {percent && <p className="field-hint">Chaque nouveau tarif est arrondi au dinar le plus proche.</p>}
        <button className="auth-submit" type="submit" disabled={!ids.length || !value}>{busy ? "Calcul…" : "Voir l’aperçu"}</button>
      </fieldset>
    </form>}
    {error && <p role="alert" className="form-message form-error">{error.message}
      {pending && !stale && " Enregistrement incertain. Réessayez la même demande sans l’appliquer deux fois ou vérifiez l’historique."}</p>}
    {(preview || stale) && <div className="review-buttons">
      <button type="button" className="auth-submit" disabled={busy} onClick={applyOrReload}>
        {busy ? "Patientez…" : stale ? "Actualiser le catalogue" : pending ? "Réessayer" : "Confirmer les tarifs"}
      </button>
      {!pending && !stale && <button type="button" className="admin-nav-link" disabled={busy}
        onClick={() => { setPreview(null); setError(null); }}>Modifier la sélection</button>}
    </div>}
  </>;
}

export default function ServicePrices({ services, csrfToken, onUpdate }) {
  const dialog = useRef(null);
  const [panel, setPanel] = useState("");
  const [busy, setBusy] = useState(false);
  useLayoutEffect(() => {
    if (panel) {
      dialog.current.showModal();
      dialog.current.querySelector("h3").focus();
    }
  }, [panel]);
  function close() {
    dialog.current.close();
    setPanel("");
  }
  return <>
    <button className="admin-nav-link prices-open" type="button" aria-haspopup="dialog" onClick={() => setPanel("prices")}>Modifier les tarifs en masse</button>
    <button className="admin-nav-link prices-open" type="button" aria-haspopup="dialog" onClick={() => setPanel("history")}>Historique des tarifs</button>
    <dialog className="service-prices" ref={dialog} aria-labelledby="prices-title"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <div className="prices-header">
        <h3 id="prices-title" tabIndex={-1}>{panel === "history" ? "Historique des tarifs" : "Modifier les tarifs en masse"}</h3>
        <button className="admin-nav-link" type="button" disabled={busy} onClick={close}>Fermer</button>
      </div>
      {panel === "history" && <PriceHistory />}
      {panel === "prices" && <PriceEditor services={services} csrfToken={csrfToken} busy={busy} setBusy={setBusy}
        onUpdate={(rows, text) => { close(); onUpdate(rows, text); }} />}
    </dialog>
  </>;
}
