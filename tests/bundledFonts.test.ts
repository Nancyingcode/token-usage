import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const stylesDirectory = resolve('src/renderer/styles');
const fontDirectory = resolve(stylesDirectory, '../assets/fonts');
const fonts = [
  {
    family: 'Token Usage Inter',
    filename: 'InterVariable.woff2',
    weight: '100 900',
    sha256: '693b77d4f32ee9b8bfc995589b5fad5e99adf2832738661f5402f9978429a8e3',
    license: 'Inter-OFL.txt',
    copyrightHolder: 'The Inter Project Authors',
  },
  {
    family: 'Token Usage Source Han',
    filename: 'SourceHanSansCN-VF.otf.woff2',
    weight: '250 900',
    sha256: '7087698d52240614659957608d8c4ad446759aee3208409dc9f566412e7af8f4',
    license: 'SourceHanSansCN-OFL.txt',
    copyrightHolder: 'Adobe',
  },
];

describe('bundled interface fonts', () => {
  it.each(fonts)('loads $family from the verified local variable font', (font) => {
    const base = readFileSync(resolve(stylesDirectory, 'base.css'), 'utf8');
    const face = base.match(/@font-face\s*\{[^}]*\}/g)?.find((rule) => rule.includes(font.family));
    expect(face).toBeDefined();
    expect(face).toContain(`src: url('../assets/fonts/${font.filename}') format('woff2');`);
    expect(face).toContain(`font-weight: ${font.weight};`);
    expect(face).toContain('font-display: swap;');
    expect(face).toContain('font-style: normal;');
    const bytes = readFileSync(resolve(fontDirectory, font.filename));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(font.sha256);
  });

  it('packages both copyright notices and full licenses as directly readable resources', () => {
    const config = readFileSync(resolve('electron-builder.yml'), 'utf8').replace(/\r\n/g, '\n');
    expect(config).toContain(
      'extraResources:\n  - from: src/renderer/assets/fonts/licenses\n    to: licenses/fonts'
    );
    for (const font of fonts) {
      const license = readFileSync(resolve(fontDirectory, 'licenses', font.license), 'utf8');
      expect(license).toContain(font.copyrightHolder);
      expect(license).toContain('SIL OPEN FONT LICENSE Version 1.1');
      expect(license).toContain('TERMINATION');
      expect(license).toContain('DISCLAIMER');
    }
  });
});
