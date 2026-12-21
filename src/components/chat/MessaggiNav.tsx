import { SubNav } from "@/components/SubNav";

export const MessaggiNav = () => (
  <SubNav
    tabs={[
      { href: "/messaggi", label: "Chat" },
      { href: "/messaggi/storico", label: "Storico e coda invii" },
    ]}
  />
);
