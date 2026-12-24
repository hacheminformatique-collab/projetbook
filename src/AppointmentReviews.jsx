import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { apiRequest, appointmentDate, priceLabel, useApiData } from "./api-client.js";
import ReportPeriod, { currentReportPeriod } from "./ReportPeriod.jsx";

const endpoint = "appointment-reviews.php";
const criteria = [
  ["welcome", "Accueil"], ["cleanliness", "Propreté"],
  ["atmosphere", "Cadre et ambiance"], ["quality", "Qualité de la prestation"],
];
const scoreFormat = new Intl.NumberFormat("fr-DZ", { maximumFractionDigits: 2 });
const shortDate = (day) => day.split("-").reverse().join("/");

function useReviews(params) {
  const [revision, setRevision] = useState(0);
  const { data, error } = useApiData(`${endpoint}?${new URLSearchParams(params)}`, revision);
  return { data, error, reload: () => setRevision((value) => value + 1) };
}

function ReviewLoading({ error, reload }) {
  return error ? <p role="alert" className="form-message form-error">{error} <button type="button" className="admin-nav-link" onClick={reload}>Réessayer</button></p>
    : <p role="status">Chargement des avis…</p>;
}

export function ReviewScore({ score, total }) {
  return <strong className="review-score"><span aria-hidden="true">★</span> {scoreFormat.format(score)}/5{total != null && ` · ${total} avis`}</strong>;
}

function ReviewRatings({ ratings }) {
  return <dl className="review-ratings">
    {criteria.map(([key, label]) => <div key={key}>
      <dt>{label}</dt><dd>{scoreFormat.format(ratings[key])}/5</dd>
      <dd aria-hidden="true"><span style={{ width: `${ratings[key] * 20}%` }} /></dd>
    </div>)}
  </dl>;
}

function ReviewSummary({ summary }) {
  return <div className="review-summary">
    <ReviewScore score={summary.score} total={summary.total} />
    <ReviewRatings ratings={summary} />
  </div>;
}

function ReviewContent({ entry }) {
  return <>
    {entry.comment ? <p className="review-text" dir="auto">{entry.comment}</p> : <p className="field-hint">Sans commentaire</p>}
    {entry.reply && <div className="review-response">
      <strong>Réponse du salon</strong><p className="review-text" dir="auto">{entry.reply}</p>
    </div>}
    {entry.reason && <p className="pro-settings-note">Motif du refus : {entry.reason}</p>}
  </>;
}

function canDiscard(dirty) {
  return !dirty || window.confirm("Abandonner vos modifications non enregistrées ?");
}

function ReviewDialog({ title, onClose, dirty, saving, children }) {
  const dialog = useRef(null);
  const heading = useRef(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    heading.current.focus();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!dirty && !saving) return;
    const warn = (event) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, saving]);
  function close() {
    if (!saving && canDiscard(dirty)) onClose();
  }
  return <dialog className="review-dialog" ref={dialog} aria-labelledby="review-dialog-title"
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header>
      <h2 id="review-dialog-title" tabIndex={-1} ref={heading}>{title}</h2>
      <button type="button" className="admin-nav-link" disabled={saving} onClick={close}>Fermer</button>
    </header>
    {children}
  </dialog>;
}

function ReviewEditor({ title, csrfToken, body, dirty, submitLabel, onClose, onSaved, onReload, children }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);
  const stale = error?.status === 409 || error?.status === 404;
  async function submit(event) {
    event.preventDefault();
    if (saving || stale) return;
    setSaving(true);
    setError(null);
    try {
      const result = await apiRequest(endpoint, { csrfToken, body });
      onSaved(result);
    } catch (cause) { setError(cause); }
    finally { setSaving(false); }
  }
  return <ReviewDialog title={title} onClose={onClose} dirty={dirty} saving={saving}>
    <form className="auth-form" onSubmit={submit}>
      <fieldset className="form-fieldset" disabled={saving || stale}>
        {children}
        <button type="submit" className="auth-submit">{saving ? "Enregistrement…" : submitLabel}</button>
      </fieldset>
      {error && <p role="alert" className="form-message form-error">{error.message}</p>}
      {stale && <button type="button" className="admin-nav-link" onClick={() => { if (canDiscard(dirty)) onReload(); }}>Actualiser l’avis</button>}
    </form>
  </ReviewDialog>;
}

function ClientReviewForm({ appointmentId, review, csrfToken, onSaved, onClose, onReload }) {
  const [ratings, setRatings] = useState(review.ratings || {});
  const [comment, setComment] = useState(review.comment || "");
  const dirty = comment !== (review.comment || "") || criteria.some(([key]) => ratings[key] !== review.ratings?.[key]);
  const visit = <p><strong>{review.salonName}</strong> · {review.serviceName}<br />{appointmentDate(review.startsAt)}</p>;
  if (!review.canEdit) return <ReviewDialog title="Mon avis" onClose={onClose}>
    {visit}
    <p><strong>{{ pending: "En attente de modération", approved: "Avis publié", rejected: "Avis refusé" }[review.status]}</strong>
      {" · "}{appointmentDate(review.submittedAt)}</p>
    <ReviewSummary summary={{ score: review.score, ...review.ratings }} />
    <ReviewContent entry={review} />
  </ReviewDialog>;
  return <ReviewEditor title={review.status ? "Modifier mon avis" : "Donner mon avis"} csrfToken={csrfToken}
    body={{ action: "submit", appointmentId, expectedVersion: review.version, ratings, comment }}
    dirty={dirty} submitLabel={review.status ? "Enregistrer les modifications" : "Envoyer mon avis"}
    onClose={onClose} onSaved={onSaved} onReload={onReload}>
    {visit}
    <p className="field-hint">{review.status ? "Avis en attente. Modifiable avant validation et jusqu’au" : "Vous pouvez noter cette visite jusqu’au"} {appointmentDate(review.deadline)} (heure d’Algérie).</p>
    <div className="review-criteria">
      {criteria.map(([key, label]) => <fieldset key={key} className="review-stars">
        <legend>{label}</legend>
        <div>
          {[1, 2, 3, 4, 5].map((value) => <label key={value}>
            <input type="radio" name={key} required value={value} checked={ratings[key] === value}
              aria-label={`${value} étoile${value > 1 ? "s" : ""} sur 5`} onChange={() => setRatings({ ...ratings, [key]: value })} />
            <span aria-hidden="true">{value <= ratings[key] ? "★" : "☆"}</span>
          </label>)}
        </div>
      </fieldset>)}
    </div>
    <label>Commentaire (facultatif)
      <textarea name="comment" dir="auto" rows={3} maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />
      <span className="field-hint">{comment.length}/1 000 · Le salon peut vous identifier. Après validation, vos notes et votre commentaire seront publics sans votre nom. Évitez les informations personnelles.</span>
    </label>
  </ReviewEditor>;
}

export function ClientReview({ appointmentId, csrfToken, onClose, onSaved }) {
  const { data, error, reload } = useReviews({ view: "mine", appointmentId });
  if (!data) return <ReviewDialog title="Mon avis" onClose={onClose}><ReviewLoading error={error} reload={reload} /></ReviewDialog>;
  return <ClientReviewForm appointmentId={appointmentId} review={data.review} csrfToken={csrfToken}
    onClose={onClose} onSaved={onSaved} onReload={reload} />;
}

export function PublicReviews({ salonId, summary }) {
  const [open, setOpen] = useState(false);
  if (!summary?.total) return null;
  return <>
    <button type="button" className="salon-reviews-open" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <ReviewScore score={summary.score} total={summary.total} /> <span>Lire les avis</span>
    </button>
    {open && <ReviewDialog title="Avis clients" onClose={() => setOpen(false)}>
      <ReviewSummary summary={summary} />
      <ReviewList view="public" salonId={salonId} />
    </ReviewDialog>}
  </>;
}

function ModerationForm({ action, entry, reasons, admin, ...props }) {
  const [reason, setReason] = useState("");
  const [reply, setReply] = useState(entry.reply);
  const reject = action === "reject";
  const respond = action === "reply";
  const title = reject ? "Refuser l’avis" : respond ? (entry.reply ? "Modifier ma réponse" : "Répondre à l’avis") : "Valider l’avis";
  const submitLabel = reject ? "Confirmer le refus" : respond ? "Publier ma réponse"
    : reply.trim() ? "Valider et publier ma réponse" : "Publier l’avis";
  const body = { action, appointmentId: entry.appointmentId, expectedVersion: entry.version };
  if (reject) body.reason = reason;
  else if (!admin) body.reply = reply;
  return <ReviewEditor {...props} title={title} body={body} dirty={!!reason || reply !== entry.reply} submitLabel={submitLabel}>
    <div>
      <ReviewScore score={entry.score} /> · {admin ? entry.salonName : entry.clientName} · {entry.serviceName}
      <ReviewRatings ratings={entry.ratings} />
      {entry.comment && <p className="review-text" dir="auto">{entry.comment}</p>}
    </div>
    {reject ? <fieldset className="review-reasons">
      <legend>Motif à communiquer au client par e-mail</legend>
      {Object.entries(reasons).map(([value, label]) => <label key={value}>
        <input type="radio" required name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
        {label}
      </label>)}
    </fieldset> : !admin && <label>Réponse publique du salon{!respond && " (facultatif)"}
      <textarea name="reply" dir="auto" rows={4} maxLength={1000} required={respond} value={reply} onChange={(event) => setReply(event.target.value)} />
      <span className="field-hint">{reply.length}/1 000 · Ne mentionnez ni le nom du client ni ses informations personnelles.</span>
    </label>}
  </ReviewEditor>;
}

function ReviewActions({ entry, admin, onAction }) {
  if (entry.status === "rejected") return null;
  if (entry.status === "approved") return <button type="button" className="admin-nav-link" aria-haspopup="dialog" onClick={() => onAction("reply")}>
    {entry.reply ? "Modifier ma réponse" : "Répondre"}
  </button>;
  if (!admin && entry.overdue) return <p className="pro-settings-note">
    {entry.comment ? "Délai dépassé. Cet avis a été transmis au super-admin BOOKILI." : "Publication automatique au prochain traitement des avis."}
  </p>;
  return <>
    {!admin && <p className="field-hint">À modérer avant le {appointmentDate(entry.deadline)} (heure d’Algérie).</p>}
    <div className="review-buttons">
      <button type="button" className="auth-submit" aria-haspopup="dialog" onClick={() => onAction("approve")}>{admin ? "Valider" : "Valider avec ou sans réponse"}</button>
      <button type="button" className="review-reject" aria-haspopup="dialog" onClick={() => onAction("reject")}>Refuser</button>
    </div>
  </>;
}

const emptyViews = {
  pending: "Aucun avis à modérer.", approved: "Aucun avis publié.", rejected: "Aucun avis refusé.",
  escalated: "Aucun commentaire transmis par les salons.", public: "Aucun avis publié.",
};

function ReviewList({ view, salonId, csrfToken, onAlert }) {
  const admin = view === "escalated";
  const published = view === "public";
  const [sort, setSort] = useState(view === "pending" || admin ? "oldest" : "newest");
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);
  const [notice, setNotice] = useState("");
  const toolbar = useRef(null);
  const { data, error, reload } = useReviews({ view, page, sort, ...(published ? { salonId } : {}) });
  useEffect(() => {
    if (data && onAlert) onAlert({ pendingCount: data.pendingCount, editedCount: data.editedCount });
  }, [data, onAlert]);

  function refresh(message = "") {
    setEditing(null);
    setNotice(message);
    if (editing && editing.action !== "reply" && page > 1 && data.entries.length === 1) setPage(page - 1);
    reload();
  }
  function changePage(value) {
    setNotice("");
    setPage(value);
    toolbar.current.focus();
  }
  return <div className="review-list">
    {view === "approved" && data?.summary && <ReviewSummary summary={data.summary} />}
    <div className="booking-toolbar">
      <label>Trier par
        <select ref={toolbar} value={sort} onChange={(event) => { setSort(event.target.value); setPage(1); setNotice(""); }}>
          <option value="newest">Plus récents</option><option value="oldest">Plus anciens</option>
          <option value="highest">Meilleures notes</option><option value="lowest">Notes les plus basses</option>
        </select>
      </label>
      {!published && <button type="button" className="admin-nav-link" onClick={() => refresh()}>Actualiser</button>}
    </div>
    {notice && <p className="form-message form-success" role="status">{notice}</p>}
    {!data && <ReviewLoading error={error} reload={reload} />}
    {data?.entries.length === 0 && <p role="status">{page > 1 ? "Aucun avis sur cette page." : emptyViews[view]}</p>}
    {data?.entries.map((entry, index) => <article className="review-entry" key={entry.appointmentId ?? `${page}-${sort}-${index}`}>
      <header>
        <ReviewScore score={entry.score} />
        {!published && <strong>{admin ? `${entry.salonName} · ${entry.city}` : entry.clientName}</strong>}
        <time dateTime={entry.date}>{entry.status === "pending" && entry.version > 1 && "Modifié le "}{shortDate(entry.date)}</time>
      </header>
      <ReviewContent entry={entry} />
      <details>
        <summary>{published ? "Détail des notes" : `Notes et rendez-vous · ${entry.serviceName}`}</summary>
        {!published && <p>{appointmentDate(entry.startsAt)}{!admin && <> – {entry.endsAt.slice(11, 16)} · {entry.staffName || "Non attribué"} · {priceLabel(entry.price)}</>}</p>}
        <ReviewRatings ratings={entry.ratings} />
      </details>
      {!published && <ReviewActions entry={entry} admin={admin} onAction={(action) => { setNotice(""); setEditing({ action, entry }); }} />}
    </article>)}
    {(page > 1 || data?.hasMore) && <nav className="pagination" aria-label="Pages des avis">
      {page > 1 && <button type="button" className="admin-nav-link" onClick={() => changePage(page - 1)}>Précédent</button>}
      <span>Page {page}</span>
      {data?.hasMore && <button type="button" className="admin-nav-link" onClick={() => changePage(page + 1)}>Suivant</button>}
    </nav>}
    {editing && <ModerationForm {...editing} csrfToken={csrfToken} admin={admin} reasons={data.reasons}
      onClose={() => setEditing(null)} onSaved={({ message }) => refresh(message)} onReload={() => refresh()} />}
  </div>;
}

const metrics = [["total", "Avis"], ["score", "Moyenne"], ["minimum", "Min."], ["maximum", "Max."], ...criteria];

function ReviewBreakdown({ title, rows }) {
  return <section className="review-breakdown">
    <h3>Par {title}</h3>
    {!rows.length ? <p>Aucun avis sur cette période.</p> : <table aria-label={`Notes par ${title}`}>
      <thead><tr><th scope="col">{title}</th>{metrics.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}</tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id ?? "unassigned"}>
        <th scope="row">{row.name}</th>
        {metrics.map(([key, label]) => <td key={key}><span aria-hidden="true">{label}</span>{scoreFormat.format(row[key])}</td>)}
      </tr>)}</tbody>
    </table>}
  </section>;
}

function ReviewStatistics() {
  const [period, setPeriod] = useState(() => currentReportPeriod("month"));
  const [includeRejected, setIncludeRejected] = useState(false);
  const { data, error, reload } = useReviews({ view: "statistics", ...period, includeRejected: includeRejected ? "1" : "0" });
  return <>
    <ReportPeriod period={period} onApply={setPeriod} />
    <label className="review-include">
      <input type="checkbox" checked={includeRejected} onChange={(event) => setIncludeRejected(event.target.checked)} />
      Inclure les avis refusés dans ce rapport
    </label>
    <p className="field-hint">Notes sur 5, déposées du {shortDate(period.from)} au {shortDate(period.to)}, hors avis en attente. Un rendez-vous combiné compte une fois pour le collaborateur et une fois par prestation.</p>
    {!data ? <ReviewLoading error={error} reload={reload} /> : <>
      <ReviewBreakdown title="collaborateur" rows={data.staff} />
      <ReviewBreakdown title="prestation" rows={data.services} />
    </>}
  </>;
}

const reviewTabs = [
  ["pending", "Avis à modérer"], ["approved", "Avis modérés"], ["rejected", "Avis refusés"],
  ["rules", "Règles de modération"], ["statistics", "Statistiques avis"],
];

export function ReviewManagement({ csrfToken, admin = false, pendingCount, onAlert }) {
  const [view, setView] = useState(admin ? "escalated" : "pending");
  return <section className="client-card review-management">
    {admin ? <p>Ces commentaires n’ont pas été traités par le salon sous 7 jours. Ils ne sont pas publics. Seul le salon peut répondre à un avis publié.</p>
      : <div className="photo-tabs" role="group" aria-label="Mes avis">
        {reviewTabs.map(([key, label]) => <button type="button" key={key} aria-pressed={view === key} onClick={() => setView(key)}>
          {label}{key === "pending" && pendingCount > 0 && ` (${pendingCount})`}
        </button>)}
      </div>}
    {view === "rules" ? <div className="review-rules">
      <h2>Qui peut laisser un avis ?</h2>
      <p>Le client qui a réservé en ligne peut noter sa visite dès la fin du rendez-vous, sauf annulation ou non-présentation. Une invitation est prévue le soir à partir de 20 h, heure d’Algérie, s’il n’a pas déjà donné son avis.</p>
      <p>Il dispose de 7 jours après l’envoi, ou après la visite en l’absence d’envoi, pour noter les quatre critères sur 5 et ajouter un commentaire facultatif. Il peut modifier un avis encore en attente pendant ce délai.</p>
      <h2>Comment modérer ?</h2>
      <p>Vous avez 7 jours après le dépôt ou la dernière modification pour valider l’avis avec ou sans réponse, ou le refuser. Seuls les avis validés sont publics et entrent dans la note du salon. La réponse reste modifiable.</p>
      <p>Un refus doit être motivé : propos injurieux, menaçants, discriminatoires ou illicites, spam, avis sans rapport avec la prestation ou contenu commercial. Une mauvaise note ne suffit pas. Le motif est envoyé au client par e-mail.</p>
      <p>Sans décision sous 7 jours, les notes sans commentaire sont publiées automatiquement. Tout commentaire non traité reste privé jusqu’à la décision du super-admin BOOKILI.</p>
    </div> : view === "statistics" ? <ReviewStatistics /> :
      <ReviewList key={view} view={view} csrfToken={csrfToken} onAlert={onAlert} />}
  </section>;
}
