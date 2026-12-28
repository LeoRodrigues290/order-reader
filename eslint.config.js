import tseslint from 'typescript-eslint';

export default tseslint.config(
    { ignores: ['dist'] },
    ...tseslint.configs.recommendedTypeChecked,
    { languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.js'] } } } },
    { rules: { '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_' }], '@typescript-eslint/require-await': 'off' } },
    // The tests read JSON answers of many forms.
    { files: ['tests/**', '**/*.js'], rules: Object.fromEntries(['assignment', 'member-access', 'argument', 'return', 'call'].map((rule) => [`@typescript-eslint/no-unsafe-${rule}`, 'off'])) },
);
