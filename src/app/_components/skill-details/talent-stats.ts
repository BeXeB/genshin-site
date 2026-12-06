import { CombatTalent, PassiveTalent } from '../../_models/character';

export type TalentStat = { name: string; value: string };

export function getTalentStats(talent: CombatTalent | PassiveTalent, level: number): TalentStat[] {
  if (!(talent as CombatTalent).attributes) {
    return [];
  }
  const combatSkill = talent as CombatTalent;
  const stats: TalentStat[] = [];
  for (const label of combatSkill.attributes.labels) {
    let stat = label.replace(/^#/, '');
    const regex = /{param(\d+):([A-Z, 0-9]+)}/g;
    let paramName: string | null = null;
    let format: string | null = null;
    let match;
    while ((match = regex.exec(label)) !== null) {
      paramName = `param${match[1]}`;
      format = match[2];

      if (paramName && format) {
        const paramValue = combatSkill.attributes.parameters[paramName][level - 1];
        let formattedValue: string;
        switch (format) {
          case `F2P`:
            formattedValue = `${(paramValue * 100).toFixed(2)}%`;
            break;
          case 'F1P':
            formattedValue = `${(paramValue * 100).toFixed(1)}%`;
            break;
          case 'P':
            formattedValue = `${(paramValue * 100).toFixed(0)}%`;
            break;
          default:
            formattedValue = paramValue.toString();
        }

        stat = stat.replace(match[0], formattedValue);
      }
    }
    stat = stat.replace(/\{LAYOUT_MOBILE#([^}]*)\}\{LAYOUT_PC#[^}]*\}\{LAYOUT_PS#[^}]*\}/g, '$1');
    const parts = stat.split('|');
    stats.push({
      name: parts[0].trim(),
      value: parts[1] ? parts[1].trim() : '',
    });
  }
  return stats;
}
