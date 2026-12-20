const serviceLabels: Record<string, string> = {
  Civil: "Civiles",
  Content_Data: "Données de contenu",
  Criminal: "Pénales",
  Device: "Appareils",
  Emergency: "Urgences",
  Subscriber_Information: "Informations d’abonné",
};

export function serviceLabel(service: string): string {
  return serviceLabels[service] ?? service.replace(/_/g, " ");
}

/** Période précédente attendue pour un semestre (« 2024-H1 » → « 2023-H2 »). */
export function previousSemester(period: string): string | null {
  const match = period.match(/^(\d{4})-H([12])$/);
  if (!match) return null;
  const year = Number(match[1]);
  return match[2] === "2" ? `${year}-H1` : `${year - 1}-H2`;
}

/**
 * Première année affichée. Les années antérieures sont masquées ; tant qu'un fichier
 * ne contient aucune donnée à partir de cette année, seule son année la plus récente
 * est affichée. Les CSV conservent l'historique complet.
 */
export const firstDisplayedYear = 2026;

export function periodYear(period: string): number {
  return Number(period.match(/\d{4}/)?.[0] ?? Number.NaN);
}
