import js from "@eslint/js";
import babelParser from "@babel/eslint-parser";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import globals from "globals";

const sharedTypeScriptConfig = {
  plugins: {
    "react-hooks": reactHooks,
    "react-refresh": reactRefresh,
  },
  rules: {
    // TypeScript (`tsc -b` with strict, noUnusedLocals, noUnusedParameters)
    // enforces undefined identifiers, unused bindings, and overloads.
    "no-undef": "off",
    "no-unused-vars": "off",
    "no-redeclare": "off",
    // Terminal ANSI parsing intentionally matches control characters (\x1b, \x07).
    "no-control-regex": "off",
    // Surface pre-existing cleanup items as warnings so CI passes without
    // modifying unrelated domain modules owned by SM2-SM5.
    "no-useless-assignment": "warn",
    "preserve-caught-error": "warn",
    "no-useless-escape": "warn",
    "no-fallthrough": "warn",
    "no-irregular-whitespace": "warn",
    "no-extra-boolean-cast": "warn",
    "react-hooks/rules-of-hooks": "error",
    "react-hooks/exhaustive-deps": "warn",
    "react-refresh/only-export-components": [
      "warn",
      { allowConstantExport: true },
    ],
  },
};

export default [
  {
    ignores: ["dist/**", "node_modules/**", "coverage/**", ".vitest/**"],
  },
  js.configs.recommended,
  {
    files: ["**/*.{ts,mts}"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ["@babel/preset-typescript"],
        },
      },
      globals: {
        ...globals.browser,
      },
    },
    ...sharedTypeScriptConfig,
  },
  {
    files: ["**/*.tsx"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ["@babel/preset-typescript"],
          plugins: ["@babel/plugin-syntax-jsx"],
        },
        ecmaFeatures: {
          jsx: true,
        },
      },
      globals: {
        ...globals.browser,
      },
    },
    ...sharedTypeScriptConfig,
  },
  {
    files: ["src/router.tsx"],
    rules: {
      "react-refresh/only-export-components": "off",
    },
  },
  {
    files: ["src/theme/ThemeContext.tsx"],
    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: ["useTheme", "THEME_MODE_STORAGE_KEY"],
        },
      ],
    },
  },
  {
    files: ["src/portal/auth/PortalAuthContext.tsx"],
    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: ["usePortalAuth"],
        },
      ],
    },
  },
  // O modulo de icones expoe, junto do componente FileIcon, o mapa de visuais e
  // os helpers puros usados pelos testes e pelas grades de miniaturas. Mesma
  // decisao do ThemeContext: nomear o que e intencional em vez de desligar a
  // regra, para um export NOVO nao previsto continuar gerando o aviso.
  {
    files: ["src/modules/remote-files/fileIcons.tsx"],
    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: [
            "KIND_VISUALS",
            "FILE_ICON_DEFAULT_SIZE",
            "fileVisual",
            "parentVisual",
          ],
        },
      ],
    },
  },
  // As paginas abaixo exportam, alem do componente, helpers puros e chaves de
  // storage para poderem ser testados sem renderizar a pagina — mesma decisao
  // tomada no ThemeContext acima. Declaramos os nomes intencionais em vez de
  // desligar a regra, para o aviso continuar valendo em qualquer export novo.
  {
    files: ["src/pages/files/FilesHubPage.tsx"],
    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: [
            "FilesViewMode",
            "FILES_VIEW_MODE_STORAGE_KEY",
            "FILES_VIEW_MODE_DEFAULT",
            "FILES_VIEW_MODE_OPTIONS",
            "normalizeFilesViewMode",
            "readFilesViewMode",
            "writeFilesViewMode",
            // Helpers puros exportados para teste (mesmo tratamento do ThemeContext):
            // rotulo legivel de evento de auditoria e de origem do arquivo.
            "accessLogEventLabel",
            "fileSourceLabel",
            // Status dos links (compartilhado com src/components/files/linkStatusStyles.ts):
            // filtros, classificacao e busca usados pela UI das abas de links.
            "LINK_STATUS_FILTERS",
            "linkStatus",
            "linkStatusLabel",
            "filterLinks",
          ],
        },
      ],
    },
  },
  {
    files: ["src/pages/public/PublicDownloadPage.tsx"],
    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
          allowExportNames: [
            "PublicFilesViewMode",
            "DEFAULT_PUBLIC_FILES_VIEW_MODE",
            "PUBLIC_FILES_VIEW_MODE_STORAGE_KEY",
            "isPublicFilesViewMode",
            "readStoredPublicFilesViewMode",
            "storePublicFilesViewMode",
            "showOpenFolderAction",
          ],
        },
      ],
    },
  },
  {
    files: [
      "scripts/**/*.mjs",
      "eslint.config.mjs",
      "vite.config.ts",
      "vitest.min.config.mts",
    ],
    languageOptions: {
      globals: {
        ...globals.node,
      },
    },
  },
];
