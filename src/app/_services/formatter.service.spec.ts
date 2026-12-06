import { FormatterService } from './formatter.service';

describe('FormatterService', () => {
  let service: FormatterService;

  beforeEach(() => {
    service = new FormatterService();
  });

  it('parses a complete LAYOUT sequence to its mobile text', () => {
    const nodes = service.parse('{LAYOUT_MOBILE#Tap}{LAYOUT_PC#Click}{LAYOUT_PS#Press}');

    expect(nodes).toEqual([{ type: 'text', text: 'Tap' }]);
  });

  it('keeps an incomplete LAYOUT sequence as text instead of looping forever', () => {
    const nodes = service.parse('Tap {LAYOUT_MOBILE#Tap}{LAYOUT_PC#Click} end');
    const text = nodes.map((node) => (node.type === 'text' ? node.text : '')).join('');

    expect(text).toBe('Tap {LAYOUT_MOBILE#Tap}{LAYOUT_PC#Click} end');
  });
});
