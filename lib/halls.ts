// Hall numbers are the stable identifiers used by reservations and conflict checks.
export const HALLS = [
  { id: 1, name: "Seminar hall", description: "A smaller hall with chairs for seminars and council-style meetings." },
  { id: 2, name: "Main hall", description: "For graduations, parties, weddings and other celebrations." },
] as const;

export function hallLabel(id: number): string {
  const hall = HALLS.find(item => item.id === id);
  return hall ? `${hall.name} (Hall ${hall.id})` : `Hall ${id}`;
}
