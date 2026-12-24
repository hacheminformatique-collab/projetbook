import { useState } from "react";
import { apiRequest, useApiData } from "./api-client.js";
import { OrderButtons } from "./AgendaCatalogControls.jsx";

const labels = {
  showTime: "Horaires du rendez-vous",
  showClient: "Nom du client",
  showServices: "Prestation(s)",
  showNote: "Note privée du rendez-vous",
};

export function AgendaBlockFields({ settings, time, client, services, note }) {
  const values = { showTime: time, showClient: client, showServices: services, showNote: note };
  const visible = (settings.fieldOrder ?? Object.keys(labels)).filter((key) => settings[key] && values[key]);
  if (!visible.length) return <span>Rendez-vous</span>;
  return visible.map((key) => {
    if (key === "showTime") return <strong key={key}>{time}</strong>;
    if (key === "showNote") return <small key={key} className="agenda-booking-note">{note}</small>;
    return <span key={key}>{values[key]}</span>;
  });
}

export default function AgendaDisplaySettings({ csrfToken }) {
  const [revision, setRevision] = useState(0);
  const { data, error } = useApiData("professional-agenda-settings.php", revision);
  const [draft, setDraft] = useState(null);
  const settings = draft ?? data?.settings;
  const [announcement, setAnnouncement] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);

  function change(key, value) {
    setDraft({ ...settings, [key]: value });
    setNotice(null);
  }

  function visibility(key, label) {
    return <label>
      <span>{label}</span>
      <select value={settings[key] ? "yes" : "no"} onChange={(event) => change(key, event.target.value === "yes")}>
        <option value="yes">Afficher</option>
        <option value="no">Masquer</option>
      </select>
    </label>;
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const response = await apiRequest("professional-agenda-settings.php", {
        csrfToken,
        body: { settings },
      });
      setDraft(response.settings);
      setNotice({ kind: "success", text: response.message });
    } catch (cause) {
      setNotice({ kind: "error", text: cause.message });
    } finally { setSaving(false); }
  }

  return <section className="client-card agenda-display-settings">
    <header>
      <div>
        <h2>Affichage des rendez-vous</h2>
        <p>Placez les informations les plus utiles en premier avec les flèches. Les détails restent accessibles en ouvrant le rendez-vous.</p>
      </div>
      <button className="auth-submit" type="submit" form="agenda-display-form" disabled={!settings?.fieldOrder || saving}>
        {saving ? "Enregistrement…" : "Enregistrer"}
      </button>
    </header>
    {notice && <p className={`form-message form-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>}
    {error || (data && !settings?.fieldOrder) ? <p className="form-message form-error" role="alert">
      {error || "Actualisez l’API pour gérer l’ordre des informations."}{" "}
      <button type="button" className="admin-nav-link" onClick={() => setRevision(revision + 1)}>Réessayer</button>
    </p> : !settings && <p role="status">Chargement des préférences…</p>}
    {settings?.fieldOrder && <form id="agenda-display-form" onSubmit={submit}>
      <div className="agenda-display-layout">
        <fieldset className="agenda-display-options" disabled={saving}>
          <legend>Informations dans le bloc rendez-vous</legend>
          {settings.fieldOrder.map((key, index) => <div key={key} className="agenda-field-row">
            {visibility(key, labels[key])}
            <OrderButtons order={settings.fieldOrder} index={index} label={labels[key]} disabled={saving}
              onChange={(order, message) => { change("fieldOrder", order); setAnnouncement(message); }} />
          </div>)}
          <span className="visually-hidden" role="status">{announcement}</span>
          {visibility("showColors", "Couleurs des prestations et de l’équipe dans les rendez-vous")}
          {visibility("showAddButton", "Raccourcis de création de rendez-vous dans l’agenda")}
        </fieldset>
        <section className="agenda-display-preview" aria-label="Aperçu d’un rendez-vous">
          <span>Aperçu</span>
          <article className={`agenda-booking-preview${settings.showColors ? " agenda-booking-colored" : ""}`}>
            <AgendaBlockFields settings={settings} time="10:00–10:30" client="Nom du client" services="Prestation" note="Note privée" />
          </article>
          <small>{settings.showAddButton ? "Les raccourcis de création seront visibles dans l’agenda." : "La création reste possible depuis un créneau libre."}</small>
        </section>
      </div>
    </form>}
  </section>;
}
