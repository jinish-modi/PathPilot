module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/test'],
  testRegex: '.*\\.e2e-spec\\.ts$',
  testTimeout: 90000,
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: 'tsconfig.e2e.json' }] },
};
