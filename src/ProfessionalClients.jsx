import { useEffect, useRef, useState } from "react";
import { algerianDate, apiRequest, appointmentDate, priceLabel } from "./api-client.js";
import ClientFieldSettings, { CustomFields, FieldLoading, fieldValue, useClientDraft, useClientFields } from "./ClientCustomFields.jsx";
import { algerianWilayas, getWilayaName } from "./data/algerian-wilayas.js";

const paymentNames = {
  cash: "Espèces", card: "Carte", transfer: "Virement", other: "Autre", gift_card: "Carte cadeau",
};

function Feedback({ notice }) {
  if (!notice) return null;
  return <p className={`form-message form-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>;
}

export const emptyClient = { firstName: "", lastName: "", email: "", phone: "", dateOfBirth: "", clientType: "", wilaya: "" };
export const clientTypes = { woman: "Femme", man: "Homme", child: "Enfant", other: "Autre" };

function StatisticsFields({ value, onChange }) {
  return <>
    <p className="field-hint">Facultatif, avec l’accord du client. Ces informations restent privées et servent aux statistiques du salon.</p>
    <div className="auth-grid client-custom-fields">
      <label>Catégorie de clientèle
        <select name="clientType" value={value.clientType} onChange={(event) => onChange({ ...value, clientType: event.target.value })}>
          <option value="">Non définie</option>
          {Object.entries(clientTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label>Wilaya de résidence
        <select name="wilaya" value={value.wilaya} onChange={(event) => onChange({ ...value, wilaya: event.target.value })}>
          <option value="">Non renseignée</option>
          {algerianWilayas.map(({ code, name }) => <option key={code} value={code}>{code} · {name}</option>)}
        </select>
      </label>
    </div>
  </>;
}

export function ClientFields({ value, onChange, config }) {
  const fields = config.fields?.filter((item) => item.active);
  function field(name) {
    return { name, value: value[name], onChange: (event) => onChange({ ...value, [name]: event.target.value }) };
  }
  return <>
    <div className="auth-grid">
      <label>Prénom<input required maxLength={100} {...field("firstName")} /></label>
      <label>Nom<input required maxLength={100} {...field("lastName")} /></label>
      <label>Téléphone<input required type="tel" maxLength={32} {...field("phone")} /></label>
      <label>E-mail<input required type="email" maxLength={254} {...field("email")} /></label>
      <label>Date de naissance<input required type="date" max={algerianDate()} {...field("dateOfBirth")} /></label>
    </div>
    {!fields && <FieldLoading error={config.error} retry={config.retry} />}
    {fields?.length > 0 && <section className="client-custom-panel">
      <h4>Champs privés du salon</h4>
      <CustomFields fields={fields} values={value.customFields} onChange={(customFields) => onChange({ ...value, customFields })} />
    </section>}
    <details className="client-custom-panel">
      <summary>Catégorie et wilaya (facultatif)</summary>
      <StatisticsFields value={value} onChange={onChange} />
    </details>
  </>;
}

function ClientTools({ mode, csrfToken, clientEditor, onClose, onSaved }) {
  const [client, setClient] = useState(emptyClient);
  const config = useClientFields(mode === "create");
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef(null);
  useClientDraft(clientEditor, Object.values(client).some(Boolean), saving);
  useEffect(() => {
    heading.current?.focus();
    if (mode !== "duplicates") return;
    const controller = new AbortController();
    setResult(null);
    setError("");
    apiRequest(`professional-clients.php?view=duplicates&page=${page}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [mode, page]);

  async function save(body) {
    setSaving(true);
    setError("");
    try {
      const response = await apiRequest("professional-clients.php", { csrfToken, body });
      onSaved(response.clientId ?? body.clientId, response.message);
    } catch (cause) { setError(cause.message); }
    finally { setSaving(false); }
  }
  function merge(primary, source) {
    if (!window.confirm(`Fusionner la fiche ${source.email} avec ${primary.email} ? Les nouveaux rendez-vous utiliseront ${primary.email}. Vous pourrez séparer les fiches depuis la fiche principale.`)) return;
    save({ action: "merge", clientId: primary.id, sourceId: source.id });
  }
  return <section className="client-card client-tools">
    <button type="button" className="admin-nav-link" disabled={saving} onClick={onClose}>← Retour au fichier clients</button>
    <h2 ref={heading} tabIndex={-1}>{mode === "create" ? "Nouveau client" : "Doublons possibles"}</h2>
    {error && <Feedback notice={{ kind: "error", text: error }} />}
    {mode === "create" ? <form className="auth-form" onSubmit={(event) => {
      event.preventDefault();
      if (config.fields && !saving) save({ action: "create", newClient: client });
    }}>
      <p>Avec l’accord du client, créez sa fiche et son compte BOOKILI sans rendez-vous ni inscription marketing. Il pourra définir son mot de passe via « Mot de passe oublié ».</p>
      <fieldset className="form-fieldset" disabled={saving}>
        <ClientFields value={client} onChange={setClient} config={config} />
        <button className="auth-submit" type="submit" disabled={!config.fields}>{saving ? "Création…" : "Créer la fiche"}</button>
      </fieldset>
    </form> : <>
      <p>Un numéro peut être partagé. Vérifiez qu’il s’agit de la même personne avant de choisir la fiche principale. Seul votre salon verra les historiques réunis. Les comptes et les rendez-vous restent distincts.</p>
      {!result && !error && <p role="status">Recherche de doublons…</p>}
      {result?.pairs.length === 0 && <p role="status">Aucun doublon détecté.</p>}
      {result?.pairs.map(({ first, second, reason }) => <article className="client-pair" key={`${first.id}-${second.id}`}>
        <h3>{reason}</h3>
        <div className="client-profile-grid">
          {[first, second].map((item) => {
            const other = item === first ? second : first;
            return <article key={item.id}>
              <strong>{item.first_name} {item.last_name}</strong>
              <span>{item.phone_number}</span><span>{item.email}</span>
              <span>Naissance : {item.date_of_birth.split("-").reverse().join("/")}</span>
              {Number(item.has_links) > 0 && <small>Fiche principale d’une fusion existante</small>}
              <button className="admin-nav-link" type="button" disabled={saving || Number(other.has_links) > 0}
                onClick={() => merge(item, other)}>Conserver cette fiche et fusionner</button>
            </article>;
          })}
        </div>
        {Number(first.has_links) > 0 && Number(second.has_links) > 0 && <p>Séparez d’abord les fiches rattachées à l’un de ces clients.</p>}
      </article>)}
      <nav className="pagination" aria-label="Pages des doublons">
        {page > 1 && <button className="admin-nav-link" type="button" disabled={saving} onClick={() => setPage(page - 1)}>Précédent</button>}
        {result?.hasMore && <button className="admin-nav-link" type="button" disabled={saving} onClick={() => setPage(page + 1)}>Suivant</button>}
      </nav>
    </>}
  </section>;
}

const emptySearch = { search: "", query: "", page: 1 };

export default function ProfessionalClients({ csrfToken, clientEditor, onBook, onReviews, onStatistics }) {
  const [mode, setMode] = useState("list");
  const deleted = mode === "deleted";
  const directoryFilters = useState(emptySearch);
  const trashFilters = useState(emptySearch);
  const [{ search, query, page }, setFilters] = deleted ? trashFilters : directoryFilters;
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null);
  const [removedId, setRemovedId] = useState(null);
  const [restoring, setRestoring] = useState(false);
  const [revision, setRevision] = useState(0);
  const [message, setMessage] = useState("");
  const searchInput = useRef(null);
  const profileHeading = useRef(null);
  const opener = useRef(null);
  const restoreFocus = useRef(false);
  useClientDraft(clientEditor, false, restoring);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), q: query });
    if (deleted) params.set("view", "deleted");
    setResult(null);
    setError("");
    apiRequest(`professional-clients.php?${params}`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setResult(data); })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [page, query, revision, deleted]);

  useEffect(() => {
    if (mode !== "list" && mode !== "deleted") return;
    if (selectedId !== null) profileHeading.current?.focus();
    else if (restoreFocus.current) {
      restoreFocus.current = false;
      if (opener.current?.isConnected) opener.current.focus();
      else searchInput.current?.focus();
    }
  }, [mode, selectedId, revision]);

  function closeProfile() {
    if (!clientEditor.canLeave()) return;
    restoreFocus.current = true;
    setMessage("");
    setSelectedId(null);
  }

  function saved(id, text) {
    setRemovedId(null);
    setMode("list");
    setRevision((value) => value + 1);
    setSelectedId(id);
    setMessage(text);
  }

  function removed(id, text) {
    opener.current = null;
    restoreFocus.current = true;
    setSelectedId(null);
    setMessage(text);
    setRemovedId(id);
    if (page > 1 && result?.clients.length === 1) setFilters({ search, query, page: page - 1 });
    setRevision((value) => value + 1);
  }

  async function restore(id) {
    setRestoring(true);
    setError("");
    try {
      const response = await apiRequest("professional-clients.php", {
        csrfToken, body: { action: "restore", clientId: id },
      });
      if (deleted && page > 1 && result?.clients.length === 1) setFilters({ search, query, page: page - 1 });
      saved(id, response.message);
    } catch (cause) { setError(cause.message); }
    finally { setRestoring(false); }
  }

  function showList(next = "list") {
    if (!clientEditor.canLeave()) return;
    if (deleted !== (next === "deleted")) setResult(null);
    setMode(next);
    setMessage("");
    setRemovedId(null);
    opener.current = null;
    restoreFocus.current = true;
  }

  function filter(next) {
    if (!clientEditor.canLeave()) return;
    setSelectedId(null);
    setMessage("");
    setRemovedId(null);
    setFilters(next);
  }

  if (mode === "fields") return <ClientFieldSettings csrfToken={csrfToken} clientEditor={clientEditor} onClose={() => showList()} />;
  if (!deleted && mode !== "list") return <ClientTools mode={mode} csrfToken={csrfToken} clientEditor={clientEditor} onSaved={saved} onClose={() => showList()} />;
  return <section className={`client-card client-directory${selectedId !== null ? " client-directory-open" : ""}`}>
    <div className="client-directory-list">
    <header className="client-directory-header">
      <div>
        <h2>{deleted ? "Fiches supprimées" : "Fichier clients"}</h2>
        <p>{deleted ? "Restaurez une fiche pour la retrouver dans votre fichier clients et la recherche de l’agenda."
          : "Coordonnées, rendez-vous et notes privées de votre établissement."}</p>
      </div>
      {result && <strong>{result.total} fiche(s)</strong>}
    </header>
    {deleted ? <button className="admin-nav-link" type="button" disabled={restoring} onClick={() => showList()}>← Retour au fichier clients</button>
    : selectedId === null && <div className="client-tools-actions">
      <button className="auth-submit" type="button" disabled={restoring} onClick={() => setMode("create")}>+ Nouveau client</button>
      <button className="admin-nav-link" type="button" disabled={restoring} onClick={onReviews}>Mes avis</button>
      <button className="admin-nav-link" type="button" disabled={restoring} onClick={onStatistics}>Statistiques clients</button>
      <button className="admin-nav-link" type="button" disabled={restoring} onClick={() => setMode("duplicates")}>Doublons possibles</button>
      <button className="admin-nav-link" type="button" disabled={restoring} onClick={() => setMode("fields")}>Champs personnalisés</button>
      <button className="admin-nav-link" type="button" disabled={restoring} onClick={() => showList("deleted")}>Fiches supprimées</button>
    </div>}
    {selectedId === null && removedId !== null && <div className="client-undo form-message form-success" role="status">
      {message}
      <button type="button" className="admin-nav-link" disabled={restoring} onClick={() => restore(removedId)}>Annuler la suppression</button>
    </div>}
    <form className="client-directory-search" onSubmit={(event) => {
      event.preventDefault();
      filter({ search, query: search.trim(), page: 1 });
    }}>
      <label htmlFor="client-directory-query">{deleted ? "Rechercher une fiche supprimée" : "Rechercher un client"}</label>
      <input ref={searchInput} id="client-directory-query" value={search} maxLength={120} placeholder="Nom, téléphone ou e-mail" onChange={(event) => setFilters({ search: event.target.value, query, page })} />
      <button className="admin-nav-link" type="submit">Rechercher</button>
      {query && <button className="admin-nav-link" type="button" onClick={() => filter(emptySearch)}>Effacer</button>}
    </form>
    {!deleted && <p className="field-hint">Fiches créées dans ce salon ou liées à un rendez-vous confirmé. Les notes restent privées.</p>}
    {error && <Feedback notice={{ kind: "error", text: error }} />}
    {!result && !error && <p role="status">Chargement des clients…</p>}
    {result?.clients.length === 0 && <p>{deleted && !query ? "Aucune fiche supprimée." : "Aucun client ne correspond à cette recherche."}</p>}
    <div className="service-list">
      {result?.clients.map((client) => <article className="service-row client-directory-row" key={client.id}>
        <div>
          <strong>{client.first_name} {client.last_name}</strong>
          <span>{client.phone_number} · {client.email}</span>
          <small>{deleted ? `Supprimée le ${appointmentDate(client.deleted_at)}` : client.appointment_count
            ? `${client.appointment_count} rendez-vous · Dernier RDV passé : ${client.latest_visit ? appointmentDate(client.latest_visit) : "Aucun"}` : "Aucun rendez-vous confirmé"}</small>
          {Number(client.has_links) > 0 && <small>Fiches fusionnées</small>}
        </div>
        {deleted ? <button className="admin-nav-link client-restore" type="button" disabled={restoring} onClick={() => restore(client.id)}
          aria-label={`Restaurer la fiche de ${client.first_name} ${client.last_name}`}>Restaurer</button> : <div className="client-directory-actions">
          <a className="admin-nav-link" href={`tel:${client.phone_number}`}>Appeler</a>
          <button className="admin-nav-link" type="button" aria-expanded={selectedId === client.id} onClick={(event) => {
            if (selectedId === client.id) closeProfile();
            else if (clientEditor.canLeave()) {
              opener.current = event.currentTarget;
              setRemovedId(null);
              setMessage("");
              setSelectedId(client.id);
            }
          }}>{selectedId === client.id ? "Fermer la fiche" : "Ouvrir la fiche"}</button>
        </div>}
      </article>)}
    </div>
    {result && <nav className="pagination" aria-label="Pages du fichier clients">
      {page > 1 && <button className="admin-nav-link" type="button" onClick={() => filter({ search, query, page: page - 1 })}>Précédent</button>}
      {result.hasMore && <button className="admin-nav-link" type="button" onClick={() => filter({ search, query, page: page + 1 })}>Suivant</button>}
    </nav>}
    </div>
    {selectedId !== null && <section className="client-profile-panel">
      <div className="client-directory-profile-bar">
        <h3 tabIndex={-1} ref={profileHeading}>Fiche client</h3>
        <button className="admin-nav-link" type="button" onClick={closeProfile}>Retour à la liste</button>
      </div>
      {message && <Feedback notice={{ kind: "success", text: message }} />}
      <ClientProfile key={`${selectedId}:${revision}`} clientId={selectedId} csrfToken={csrfToken} clientEditor={clientEditor}
        onBook={onBook} onSeparated={saved} onDeleted={removed} />
    </section>}
  </section>;
}

export function ClientProfile({ clientId, csrfToken, clientEditor, onBook, onSeparated, onDeleted }) {
  const [historyPage, setHistoryPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const loaded = detail?.historyPage === historyPage;

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ clientId: String(clientId), historyPage: String(historyPage) });
    setError("");
    apiRequest(`professional-clients.php?${params}`, { signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setDetail(result); })
      .catch((cause) => {
        if (controller.signal.aborted) return;
        if (cause.status === 410) setDetail(null);
        setError(cause.message);
      });
    return () => controller.abort();
  }, [clientId, historyPage, retry]);

  return <>
    {!detail && error && <Feedback notice={{ kind: "error", text: error }} />}
    {!detail && !error && <p role="status">Chargement de la fiche client…</p>}
    {detail && <ClientDetail
      key={detail.client.id}
      csrfToken={csrfToken}
      detail={detail}
      clientEditor={clientEditor}
      onBook={onBook}
      onSeparated={onSeparated}
      onDeleted={onDeleted}
      historyPage={historyPage}
      historyLoading={!loaded && !error}
      historyError={error}
      onHistoryPage={setHistoryPage}
      onRetry={() => setRetry((value) => value + 1)}
    />}
  </>;
}

function ClientDetail({ csrfToken, detail, clientEditor, onBook, onSeparated, onDeleted, historyPage, historyLoading, historyError, onHistoryPage, onRetry }) {
  const { client, appointments, hasMoreHistory, linkedClients = [], fields = [] } = detail;
  const [draft, setDraft] = useState(null);
  const [savedNote, setSavedNote] = useState(null);
  const [fieldDraft, setFieldDraft] = useState(null);
  const [savedFields, setSavedFields] = useState(null);
  const [fieldNotice, setFieldNotice] = useState(null);
  const [active, setActive] = useState("history");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const [actionError, setActionError] = useState("");
  const useSaved = savedNote && (!client.private_note_updated_at || savedNote.updatedAt >= client.private_note_updated_at);
  const originalNote = useSaved ? savedNote.text : client.private_note;
  const note = draft ?? originalNote;
  const updatedAt = useSaved ? savedNote.updatedAt : client.private_note_updated_at;
  const noteBytes = new TextEncoder().encode(note).length;
  const originalFields = savedFields ?? { ...client.customFields, clientType: client.clientType ?? "", wilaya: client.wilaya ?? "" };
  const values = fieldDraft ?? originalFields;
  const statisticsChanged = values.wilaya !== originalFields.wilaya || values.clientType !== originalFields.clientType;
  const fieldsChanged = statisticsChanged || fields.some(({ id }) => (values[id] ?? "") !== (originalFields[id] ?? ""));
  const dirty = fieldsChanged || note !== originalNote;
  useClientDraft(clientEditor, dirty, saving);

  async function changeMembership(action, source) {
    const removing = action === "delete";
    if (!window.confirm(removing
      ? `Supprimer la fiche de ${client.first_name} ${client.last_name} de ce salon ? Son compte, ses rendez-vous et ses ventes sont conservés. Vous pourrez la restaurer dans « Fiches supprimées ».`
      : `Séparer ${source.email} de la fiche ${client.email} ? Chaque fiche retrouvera son propre historique.`)) return;
    setSaving(true);
    setActionError("");
    try {
      const result = await apiRequest("professional-clients.php", {
        csrfToken, body: { action, clientId: client.id, sourceId: source?.id },
      });
      if (removing) onDeleted(client.id, result.message);
      else onSeparated(client.id, result.message);
    } catch (cause) { setActionError(cause.message); }
    finally { setSaving(false); }
  }

  async function saveFields(event) {
    event.preventDefault();
    if (saving || !fieldsChanged) return;
    const customFields = {};
    const statistics = statisticsChanged ? { clientType: values.clientType, wilaya: values.wilaya } : {};
    for (const { id, required } of fields) {
      if (required || values[id] !== originalFields[id]) customFields[id] = (values[id] ?? "").trim();
    }
    setSaving(true);
    setFieldNotice(null);
    try {
      const result = await apiRequest("professional-clients.php", {
        csrfToken, body: { action: "save_fields", clientId: client.id, customFields, ...statistics },
      });
      setSavedFields({ ...originalFields, ...customFields, ...statistics });
      setFieldDraft(null);
      setFieldNotice({ kind: "success", text: result.message });
    } catch (cause) { setFieldNotice({ kind: "error", text: cause.message }); }
    finally { setSaving(false); }
  }

  async function saveNote(event) {
    event.preventDefault();
    if (saving || noteBytes > 4000) return;
    setSaving(true);
    setNotice(null);
    try {
      const result = await apiRequest("professional-clients.php", {
        csrfToken,
        body: { action: "save_note", clientId: client.id, note },
      });
      setSavedNote({ text: note.trim(), updatedAt: result.updatedAt });
      setDraft(null);
      setNotice({ kind: "success", text: result.message });
    } catch (cause) {
      setNotice({ kind: "error", text: cause.message });
    } finally { setSaving(false); }
  }

  return <section className="client-profile" data-section={active}>
    <header className="client-profile-heading">
      <div>
        <p className="eyebrow">Fiche client</p>
        <h3>{client.first_name} {client.last_name}</h3>
      </div>
      <div className="client-profile-actions">
        {onBook && <button className="admin-nav-link" type="button" disabled={saving} onClick={() => onBook(client)}>Prendre rendez-vous</button>}
        <a className="admin-nav-link" href={`tel:${client.phone_number}`}>Appeler</a>
        <a className="admin-nav-link" href={`mailto:${client.email}`}>Envoyer un e-mail</a>
      </div>
    </header>
    <p className="client-profile-contact">{client.phone_number} · {client.email}</p>
    {linkedClients.length > 0 && <section className="client-linked">
      <h4>Fiches rattachées dans ce salon</h4>
      {actionError && <Feedback notice={{ kind: "error", text: actionError }} />}
      {linkedClients.map((source) => <div key={source.id}>
        <strong>{source.first_name} {source.last_name}</strong> · {source.phone_number} · {source.email}
        {source.clientType && <p>Catégorie : {clientTypes[source.clientType]}</p>}
        {source.wilaya && <p>Wilaya de résidence : {getWilayaName(source.wilaya)}</p>}
        {fields.map((field) => source.customFields?.[field.id] && <p key={field.id}>{field.label} : {fieldValue(field, source.customFields[field.id])}</p>)}
        {source.private_note && <p className="client-appointment-note">Note privée : {source.private_note}</p>}
        {onSeparated && <button className="admin-nav-link" type="button" disabled={saving || dirty} onClick={() => changeMembership("unmerge", source)}>Séparer cette fiche</button>}
      </div>)}
      {onSeparated && <p className="field-hint">{dirty ? "Enregistrez ou annulez vos modifications avant de séparer les fiches." : "Séparez les fiches avant d’en supprimer une."}</p>}
    </section>}
    <div className="client-profile-grid client-profile-summary">
      <article><span>Prochain rendez-vous</span><strong>{client.next_appointment ? appointmentDate(client.next_appointment) : "Aucun"}</strong></article>
      <article><span>Dernière visite avec vente</span><strong>{client.last_paid_visit ? appointmentDate(client.last_paid_visit) : "Aucune"}</strong></article>
      <article><span>Ventes liées aux rendez-vous</span><strong>{priceLabel(client.total_spent_dzd)}</strong></article>
    </div>
    <details className="client-custom-panel">
      <summary>{fields.length ? "Champs personnalisés, catégorie et wilaya" : "Catégorie et wilaya"} · privés{fieldsChanged && " (non enregistrés)"}</summary>
      <form className="auth-form" onSubmit={saveFields}>
        <fieldset className="form-fieldset" disabled={saving}>
          {fields.length > 0 && <CustomFields fields={fields} values={values} onChange={(next) => { setFieldDraft(next); setFieldNotice(null); }} />}
          <StatisticsFields value={values} onChange={(next) => { setFieldDraft(next); setFieldNotice(null); }} />
          <div className="client-directory-actions">
            <button type="submit" className="admin-nav-link" disabled={!fieldsChanged}>Enregistrer les champs</button>
            {fieldsChanged && <button type="button" className="admin-nav-link" onClick={() => { setFieldDraft(null); setFieldNotice(null); }}>Annuler</button>}
          </div>
        </fieldset>
        <Feedback notice={fieldNotice} />
      </form>
    </details>
    <div className="client-profile-switch" role="group" aria-label="Rubriques de la fiche client">
      {[["history", "Historique"], ["note", "Note privée"], ["info", "Infos"]].map(([value, label]) =>
        <button key={value} type="button" aria-pressed={active === value} onClick={() => setActive(value)}>{label}</button>)}
    </div>
    <div className="client-profile-body">
    <section className="client-appointment-history">
      <h4>Historique des rendez-vous</h4>
      {historyLoading && <p role="status">Chargement de l’historique…</p>}
      {historyError && <>
        <Feedback notice={{ kind: "error", text: historyError }} />
        <button className="admin-nav-link" type="button" onClick={onRetry}>Réessayer</button>
      </>}
      {!historyLoading && !historyError && <>
      {appointments.length === 0 && <p>Aucun rendez-vous dans cette fiche.</p>}
      <div className="appointment-list">
        {appointments.map((appointment) => <article className="appointment-card" key={appointment.id}>
          <header className="client-history-heading">
            <strong>{appointmentDate(appointment.starts_at)} · {appointment.service_name}</strong>
            <span className={`client-status-${appointment.status}`}>{appointment.status === "cancelled" ? "Annulé" : appointment.status === "no_show" ? "Non présenté" : "Confirmé"}</span>
          </header>
          <p>{priceLabel(appointment.price_dzd)}</p>
          {linkedClients.length > 0 && <p className="field-hint">Compte du rendez-vous : {linkedClients.find((item) => Number(item.id) === Number(appointment.client_id))?.email ?? client.email}</p>}
          {appointment.private_note && <p className="client-appointment-note"><strong>Note privée du rendez-vous :</strong> {appointment.private_note}</p>}
          {appointment.sale_total_dzd !== null && <p className="field-hint">{appointment.voided_at ? "Vente annulée" : `Vente liée : ${priceLabel(appointment.sale_total_dzd)}${appointment.payment_method ? ` · ${paymentNames[appointment.payment_method] || appointment.payment_method}` : ""}`}</p>}
        </article>)}
      </div>
      <nav className="pagination" aria-label="Pages de l’historique client">
        {historyPage > 1 && <button className="admin-nav-link" type="button" onClick={() => onHistoryPage(historyPage - 1)}>Rendez-vous plus récents</button>}
        {hasMoreHistory && <button className="admin-nav-link" type="button" onClick={() => onHistoryPage(historyPage + 1)}>Rendez-vous plus anciens</button>}
      </nav>
      </>}
    </section>
    <form className="client-private-note" onSubmit={saveNote}>
      <div className="client-note-heading"><label htmlFor={`client-note-${client.id}`}>Note permanente</label><span>Privée</span></div>
      <p className="field-hint">Visible uniquement par les professionnels de votre établissement. La note n’est pas visible par le client ni par les autres salons.</p>
      <textarea id={`client-note-${client.id}`} rows={4} maxLength={4000} value={note} disabled={saving} onChange={(event) => { setDraft(event.target.value); setNotice(null); }} />
      <div className="client-note-footer">
        <span>{noteBytes} / 4 000 octets{updatedAt && ` · Modifiée le ${appointmentDate(updatedAt)}`}</span>
        <button className="admin-nav-link" type="submit" disabled={saving || noteBytes > 4000}>{saving ? "Enregistrement…" : "Enregistrer la note"}</button>
        {note !== originalNote && <button type="button" className="admin-nav-link" disabled={saving} onClick={() => { setDraft(null); setNotice(null); }}>Annuler</button>}
      </div>
      <Feedback notice={notice} />
    </form>
    </div>
    <details className="client-profile-info" open={active === "info" || undefined}>
      <summary>Autres informations et statistiques</summary>
      <div className="client-profile-grid">
        <article><span>Date de naissance</span><strong>{client.date_of_birth.split("-").reverse().join("/")}</strong></article>
        <article><span>Rendez-vous</span><strong>{client.appointment_count} au total · {client.confirmed_count} confirmé(s) · {client.cancelled_count} annulé(s){client.no_show_count > 0 && ` · ${client.no_show_count} non présenté(s)`}</strong></article>
      </div>
      <h4>Dépenses liées aux rendez-vous</h4>
      <p className="field-hint">Toutes les ventes non annulées rattachées à un rendez-vous de ce client dans le salon. Les achats sans rendez-vous ne sont pas attribués.</p>
      <div className="client-profile-grid">
        <article><span>Total des ventes</span><strong>{priceLabel(client.total_spent_dzd)}</strong></article>
        <article><span>Encaissé hors cartes cadeaux</span><strong>{priceLabel(client.total_collected_dzd)}</strong></article>
        <article><span>Cartes cadeaux utilisées</span><strong>{priceLabel(client.total_gift_card_dzd)}</strong></article>
      </div>
      <h4>Fréquence des visites</h4>
      <p className="field-hint">Seuls les rendez-vous terminés avec une vente non annulée comptent. Plusieurs rendez-vous le même jour comptent comme un seul jour de visite.</p>
      <div className="client-profile-grid">
        <article><span>Jours de visite</span><strong>{client.paid_visit_days}</strong></article>
        <article><span>Dernière visite avec vente</span><strong>{client.last_paid_visit ? appointmentDate(client.last_paid_visit) : "Aucune"}</strong></article>
        <article><span>Intervalle moyen</span><strong>{client.average_visit_interval_days == null ? "Au moins deux jours de visite nécessaires" : `${client.average_visit_interval_days.toLocaleString("fr-FR")} j`}</strong></article>
      </div>
    </details>
    {onDeleted && linkedClients.length === 0 && <footer className="client-delete">
      <button type="button" className="admin-nav-link" disabled={saving || dirty} onClick={() => changeMembership("delete")}>Supprimer la fiche</button>
      {dirty && <p className="field-hint">Enregistrez ou annulez vos modifications avant la suppression.</p>}
      {actionError && <Feedback notice={{ kind: "error", text: actionError }} />}
    </footer>}
  </section>;
}
