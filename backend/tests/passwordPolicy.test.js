const { evaluatePassword } = require('../src/utils/passwordPolicy');

describe('Política de contraseñas (NIST 800-63B)', () => {
  const ctx = { email: 'andrea.mora@correo.cr', fullName: 'Andrea Mora Solís' };
  const codes = (pw, extra = {}) => evaluatePassword(pw, { ...ctx, ...extra }).map((i) => i.code);

  it('acepta una contraseña con mayúscula, minúscula, número y símbolo', () => {
    expect(codes('Tortuga#Azul9')).toEqual([]);
    expect(codes('abcdefgh')).toEqual(expect.arrayContaining(['NO_UPPER', 'NO_DIGIT', 'NO_SYMBOL']));
  });
  it('rechaza cortas, comunes, secuencias y repeticiones', () => {
    expect(codes('Ab1!')).toContain('TOO_SHORT');
    expect(codes('Password#2026aa')).toContain('COMMON');
    expect(codes('Ab#123456789012')).toContain('PATTERN');
    expect(codes('Abc#abcabcabcabc')).toContain('PATTERN');
  });
  it('rechaza contraseñas con el nombre, correo o la marca', () => {
    expect(codes('Andreamora-es-2026!')).toContain('CONTAINS_EMAIL');
    expect(codes('La-Solis-casa-2026')).toContain('CONTAINS_NAME');
    expect(codes('Me-encanta-verticecr-9')).toContain('COMMON');
  });
  it('limita a 72 bytes para evitar el truncado silencioso de bcrypt', () => {
    expect(codes('Xy7!'.repeat(30))).toContain('TOO_LONG');
  });
  it('el mínimo es 8 también con MFA', () => {
    expect(codes('Tortuga-9', { mfa: true })).toEqual([]);
    expect(codes('Co1!', { mfa: true })).toContain('TOO_SHORT');
  });
});

