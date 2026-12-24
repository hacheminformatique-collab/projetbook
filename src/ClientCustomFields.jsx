import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiRequest } from "./api-client.js";

const formats = { text: "Texte court", date: "Date", yes_no: "Oui ou non" };
const emptyField = { label: "", type: "text", required: false, active: true };

export function useClientDraft({ status }, dirty, saving) {
  useLayoutEffect(() => {
    if (!dirty && !saving) return;
    status.current = saving ? "saving" : "dirty";
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => {
      status.current = "";
      window.removeEventListener("beforeunload", warn);
    };
  }, [status, dirty, saving]);
}

export function useClientFields(enabled) {
  const [fields, setFields] = useState(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    setFields(null);
    setError("");
    if (!enabled) return;
    const controller = new AbortController();
    apiRequest("professional-client-fields.php", { signal: controller.signal })
      .then((result) => {
        if (!Array.isArray(result.fields)) throw new Error("Impossible de lire les champs du salon.");
        if (!controller.signal.aborted) setFields(result.fields);
      })
      .catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, [enabled, revision]);
  return { fields, setFields, error, retry: () => setRevision((current) => current + 1) };
}

export function FieldLoading({ error, retry }) {
  if (!error) return <p role="status">Chargement des champs…</p>;
  return <p role="alert" className="form-message form-error">{error} <button type="button" className="admin-nav-link" onClick={retry}>Réessayer</button></p>;
}

export function CustomFields({ fields, values = {}, onChange }) {
  return <div className="auth-grid client-custom-fields">
    {fields.map((field) => {
      const props = {
        name: `field-${field.id}`, required: field.required, value: values[field.id] ?? "",
        onChange: (event) => onChange({ ...values, [field.id]: event.target.value }),
      };
      return <label key={field.id}>
        {field.label}{field.required ? " (obligatoire)" : ""}
        {field.type === "yes_no" ? <select {...props}>
          <option value="">Non renseigné</option>
          <option value="yes">Oui</option>
          <option value="no">Non</option>
        </select> : <input {...props} type={field.type} maxLength={255} autoComplete="off" />}
      </label>;
    })}
  </div>;
}

export function fieldValue(field, value) {
  if (field.type === "yes_no") return value === "yes" ? "Oui" : "Non";
  if (field.type === "date") return value.split("-").reverse().join("/");
  return value;
}

export default function ClientFieldSettings({ csrfToken, clientEditor, onClose }) {
  const { fields, setFields, error, retry } = useClientFields(true);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(null);
  const heading = useRef(null);
  const input = useRef(null);
  const original = fields?.find((field) => field.id === editing?.id) ?? emptyField;
  useClientDraft(clientEditor, !!editing && Object.keys(emptyField).some((key) => editing[key] !== original[key]), saving);

  useEffect(() => {
    if (editing) input.current?.focus();
    else heading.current?.focus();
  }, [!!editing]);

  function edit(field) {
    setNotice(null);
    setEditing(field);
  }
  async function save(event) {
    event.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const result = await apiRequest("professional-client-fields.php", { csrfToken, body: editing });
      setFields(result.fields);
      setEditing(null);
      setNotice({ kind: "success", text: editing.active ? "Champ enregistré." : "Champ masqué. Les valeurs sont conservées." });
    } catch (cause) { setNotice({ kind: "error", text: cause.message }); }
    finally { setSaving(false); }
  }

  return <section className="client-card pro-settings client-field-settings">
    {onClose && !editing && <button type="button" className="admin-nav-link" onClick={onClose}>← Retour au fichier clients</button>}
    <div className="pro-settings-header">
      <h2 tabIndex={-1} ref={heading}>Champs personnalisés</h2>
      {fields && !editing && <button type="button" className="auth-submit" onClick={() => edit(emptyField)}>+ Ajouter un champ</button>}
    </div>
    <p>Ces informations sont privées et propres à votre salon. Elles ne sont pas demandées lors d’une réservation en ligne.</p>
    {!fields && <FieldLoading error={error} retry={retry} />}
    {notice && <p className={`form-message form-${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>{notice.text}</p>}
    {editing ? <form className="auth-form pro-settings-editor" onSubmit={save}>
      <fieldset className="form-fieldset" disabled={saving}>
        <label>Nom du champ<input required ref={input} maxLength={80} placeholder="Ex. : Adresse postale, référence couleur"
          value={editing.label} onChange={(event) => setEditing({ ...editing, label: event.target.value })} /></label>
        <label>Format<select disabled={!!editing.id} value={editing.type} onChange={(event) => setEditing({ ...editing, type: event.target.value })}>
          {Object.entries(formats).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select></label>
        <p className="field-hint">Pour préserver les valeurs déjà saisies, le format reste fixe après la création du champ.</p>
        <label className="checkbox-label"><input type="checkbox" checked={editing.active}
          onChange={(event) => setEditing({ ...editing, active: event.target.checked })} />Afficher dans les fiches clients</label>
        {editing.active ? <label className="checkbox-label"><input type="checkbox" checked={editing.required}
          onChange={(event) => setEditing({ ...editing, required: event.target.checked })} />Saisie obligatoire par le salon à la création ou à la mise à jour des champs</label>
          : <p className="field-hint">Les valeurs existantes seront conservées si vous réaffichez ce champ.</p>}
        <div className="review-buttons">
          <button className="auth-submit" type="submit">{saving ? "Enregistrement…" : "Enregistrer"}</button>
          <button className="admin-nav-link" type="button" onClick={() => { setEditing(null); setNotice(null); }}>Annuler</button>
        </div>
      </fieldset>
    </form> : fields && <div className="service-list">
      {!fields.length && <p>Ajoutez un premier champ, par exemple la référence de la coloration habituelle.</p>}
      {fields.map((field) => <div key={field.id} className="pro-settings-row">
        <span><strong>{field.label}</strong><br />{formats[field.type]}</span>
        <span className="pro-settings-status">{!field.active ? "Masqué" : field.required ? "Obligatoire" : "Facultatif"}</span>
        <button type="button" className="admin-nav-link" aria-label={`Modifier ${field.label}`} onClick={() => edit(field)}>Modifier</button>
      </div>)}
    </div>}
  </section>;
}
