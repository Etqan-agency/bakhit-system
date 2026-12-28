import { PRESENCE, type Presence } from "@/lib/needs";
import styles from "./presence.module.css";
import { Avatar } from "./primitives";

export const PresenceDot = ({ presence }: { presence: Presence }) => (
  <i className={styles.dot} data-presence={presence} title={PRESENCE[presence]} />
);
/** A colleague with "حالتي" on the corner of the picture */
export const Face = ({ name, presence }: { name: string; presence: Presence | null }) => (
  // Not a span: on phones the account button hides every span but its avatar.
  <i className={styles.face}>
    <Avatar name={name} />
    {presence && <PresenceDot presence={presence} />}
  </i>
);
