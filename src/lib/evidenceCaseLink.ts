import type { InvestigationCase } from '../types/investigation';
import { LOCAL_CASES_KEY, readLocalList, writeLocalList } from './capture';

/**
 * Le dossier actif du graphe, tel que transmis à l'onglet Preuves.
 * On ne copie volontairement que des données descriptives : le graphe lui-même
 * reste dans le store et n'est jamais dupliqué dans le stockage des preuves.
 */
export interface GraphCaseRef {
  id: string;
  name: string;
  description?: string;
  notes?: string;
  entityCount?: number;
  linkCount?: number;
}

export function findLinkedEvidenceCase(
  cases: InvestigationCase[],
  graphCaseId: string
): InvestigationCase | undefined {
  return cases.find((item) => item.graphCaseId === graphCaseId);
}

/**
 * Retrouve — ou crée — le dossier de preuves attaché au dossier de graphe actif.
 *
 * Deux règles importantes :
 * 1. Un dossier existant portant exactement le même nom est **adopté** plutôt
 *    que dupliqué : les utilisateurs qui avaient déjà des preuves avant ce lien
 *    ne les perdent pas et ne voient pas un second dossier fantôme.
 * 2. L'écriture n'a lieu qu'à l'ouverture de l'onglet Preuves, pas à la création
 *    d'un dossier de graphe : on ne pollue pas le stockage de quelqu'un qui
 *    n'utilise jamais le module de preuves.
 */
export function ensureLinkedEvidenceCase(graphCase: GraphCaseRef): {
  cases: InvestigationCase[];
  investigationCase: InvestigationCase;
  created: boolean;
  adopted: boolean;
} {
  const existing = readLocalList<InvestigationCase>(LOCAL_CASES_KEY);
  const linked = findLinkedEvidenceCase(existing, graphCase.id);
  if (linked) {
    return { cases: existing, investigationCase: linked, created: false, adopted: false };
  }

  const wantedName = graphCase.name.trim().toLowerCase();
  const byName = wantedName
    ? existing.find((item) => item.case_name.trim().toLowerCase() === wantedName)
    : undefined;

  if (byName) {
    const cases = existing.map((item) =>
      item.id === byName.id ? { ...item, graphCaseId: graphCase.id } : item
    );
    writeLocalList(LOCAL_CASES_KEY, cases);
    const adoptedCase = cases.find((item) => item.id === byName.id);
    if (!adoptedCase) {
      // Ne devrait pas arriver, mais on ne renvoie jamais un dossier inexistant.
      throw new Error('Adopted evidence case disappeared after write');
    }
    return { cases, investigationCase: adoptedCase, created: false, adopted: true };
  }

  const now = new Date().toISOString();
  const created: InvestigationCase = {
    id: crypto.randomUUID(),
    graphCaseId: graphCase.id,
    case_name: graphCase.name,
    investigating_officer: '',
    agency: '',
    notes: graphCase.notes?.trim() || graphCase.description?.trim() || '',
    created_at: now,
    updated_at: now,
  };
  const cases = [created, ...existing];
  writeLocalList(LOCAL_CASES_KEY, cases);
  return { cases, investigationCase: created, created: true, adopted: false };
}
