import { CombatTalent } from '../../_models/character';
import { getTalentStats } from './talent-stats';

describe('getTalentStats', () => {
  const talent = {
    attributes: {
      labels: [
        '#{LAYOUT_MOBILE#Tap}{LAYOUT_PC#Press}{LAYOUT_PS#Press} DMG|{param1:F1P}',
        'CD|{param2:F1}s',
      ],
      parameters: {
        param1: [2.8672],
        param2: [7],
      },
    },
  } as unknown as CombatTalent;

  it('strips the leading # and replaces layout tags in the stat name with the mobile text', () => {
    expect(getTalentStats(talent, 1)).toEqual([
      { name: 'Tap DMG', value: '286.7%' },
      { name: 'CD', value: '7s' },
    ]);
  });
});
