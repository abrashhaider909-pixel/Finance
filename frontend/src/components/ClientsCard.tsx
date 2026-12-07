import { Link } from "react-router-dom";
import { CLIENTS_TEXT as T } from "../lib/clients";
import { CLIENTS_ON, CLIENTS_PATH } from "../lib/clientsSwitch";

/** CLIENTS-1: the Dashboard card that leads to /clients. Hidden when the kill switch is off. */
export default function ClientsCard() {
  if (!CLIENTS_ON) return null;
  return (
    <section className="saved-calculation-card" aria-labelledby="clients-title" style={{ marginBottom: 20 }}>
      <h2 id="clients-title">{T.card.title}</h2>
      <p>{T.card.body}</p>
      <Link to={CLIENTS_PATH}>{T.card.link}</Link>
    </section>
  );
}
