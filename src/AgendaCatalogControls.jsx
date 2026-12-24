import { useEffect, useRef, useState } from "react";
import { apiRequest } from "./api-client.js";

const colors = [
  ["Rose", "#b72f6c"], ["Violet", "#7041ac"], ["Bleu", "#2863b8"],
  ["Turquoise", "#087d79"], ["Vert", "#4d782a"], ["Orange", "#d96710"],
];

export function ColorMark({ color }) {
  return color ? <span className="agenda-color-mark" style={{ backgroundColor: color }} aria-hidden="true" /> : null;
}

export function AgendaColor({ value, onChange, staff = false }) {
  return <fieldset className="agenda-color-picker">
    <legend>Couleur dans l’agenda</legend>
    <div>
      {colors.map(([label, color]) => <button key={color} type="button" aria-label={label} title={label}
        aria-pressed={value === color} onClick={() => onChange(color)}>
        <ColorMark color={color} />
      </button>)}
      <input type="color" aria-label="Couleur personnalisée" value={value ?? "#962454"} onChange={(event) => onChange(event.target.value)} />
      <button type="button" className="admin-nav-link" aria-pressed={!value} onClick={() => onChange(null)}>Automatique</button>
    </div>
    <p className="field-hint">{staff
      ? "Repère de l’équipe et couleur des rendez-vous sans couleur de prestation."
      : "La couleur de la première prestation prime sur celle du collaborateur."}</p>
  </fieldset>;
}

export function OrderButtons({ order, index, label, disabled, onChange }) {
  const movedButton = useRef(null);
  useEffect(() => {
    const button = movedButton.current;
    if (!button) return;
    const target = button.disabled ? button.parentElement.querySelector("button:enabled") : button;
    target?.focus();
    movedButton.current = null;
  }, [index]);

  function move(event, offset) {
    const target = index + offset;
    const next = [...order];
    [next[index], next[target]] = [next[target], next[index]];
    movedButton.current = event.currentTarget;
    onChange(next, `${label} : position ${target + 1} sur ${order.length}.`);
  }

  return <>
    <button className="admin-nav-link" type="button" aria-label={`Monter ${label}`} disabled={disabled || index === 0} onClick={(event) => move(event, -1)}>↑</button>
    <button className="admin-nav-link" type="button" aria-label={`Descendre ${label}`} disabled={disabled || index === order.length - 1} onClick={(event) => move(event, 1)}>↓</button>
  </>;
}

export function CatalogOrder({ kind, items, csrfToken, onUpdate }) {
  const dialog = useRef(null);
  const [order, setOrder] = useState([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const [announcement, setAnnouncement] = useState("");
  const staff = kind === "staff";
  const title = staff ? "Organiser l’équipe" : "Organiser les prestations";
  const stale = error?.status === 409;

  function open() {
    setOrder(items);
    setError(null);
    setAnnouncement("");
    dialog.current.showModal();
    dialog.current.querySelector("h3").focus();
  }

  async function save() {
    setSaving(true);
    setError(null);
    try {
      const result = await apiRequest(`professional-${kind}.php`, stale ? {} : {
        csrfToken, body: { action: "reorder", previousIds: items.map((item) => item.id), ids: order.map((item) => item.id) },
      });
      dialog.current.close();
      onUpdate(result[kind], stale ? "Liste actualisée. Vérifiez le nouvel ordre avant de le modifier."
        : staff ? "Ordre de l’équipe enregistré." : "Ordre des prestations enregistré.");
    } catch (cause) { setError(cause); }
    finally { setSaving(false); }
  }

  return <>
    <button className="admin-nav-link catalog-order-open" type="button" onClick={open}>{title}</button>
    <dialog ref={dialog} className="catalog-order" aria-labelledby="catalog-order-title"
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      onClose={(event) => { if (!event.currentTarget.open) setOrder([]); }}>
      <h3 id="catalog-order-title" tabIndex={-1}>{title}</h3>
      <p className="field-hint">{staff
        ? "Cet ordre détermine les colonnes de l’agenda et le premier collaborateur proposé à disponibilité égale."
        : "Cet ordre s’applique à l’agenda, à la réservation en ligne et à la caisse. Le catalogue reste regroupé par catégorie."}</p>
      <ol>
        {order.map((item, index) => <li key={item.id}>
          <span><ColorMark color={item.agenda_color} />{item.name}{!Number(item.is_active) && <small>{staff ? " · Inactif" : " · Masquée"}</small>}</span>
          <OrderButtons order={order} index={index} label={item.name} disabled={saving || stale}
            onChange={(next, message) => { setOrder(next); setAnnouncement(message); }} />
        </li>)}
      </ol>
      <span className="visually-hidden" role="status">{announcement}</span>
      {error && <p className="form-message form-error" role="alert">{error.message}</p>}
      <div className="review-buttons">
        <button className="auth-submit" type="button" disabled={saving} onClick={save}>{saving ? "Patientez…" : stale ? "Actualiser la liste" : "Enregistrer l’ordre"}</button>
        <button className="admin-nav-link" type="button" disabled={saving} onClick={() => dialog.current.close()}>Annuler</button>
      </div>
    </dialog>
  </>;
}
