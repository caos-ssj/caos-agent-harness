# GitLab → GitHub

GitLab es la fuente oficial. Usa **una sola** alternativa por repositorio y no escribas directamente en GitHub. Las rutas y visibilidad del destino deben verificarse antes de activar. Los repositorios de perfil tienen nombres distintos y deben configurarse individualmente.

## A. Push mirror en GitLab (recomendado)

La [documentación oficial](https://docs.gitlab.com/user/project/repository/mirror/push/) indica disponibilidad Free, Premium y Ultimate en GitLab.com; el plan real de la cuenta no fue verificado. En cada proyecto: Settings → Repository → Mirroring repositories → Add new; URL `https://github.com/caos-ssj/<repo>.git`; dirección Push; autenticación Username and Password; usuario `caos-ssj`, contraseña un PAT fine-grained limitado al repositorio, con Contents: Read and write. Si se deben modificar workflows, puede requerirse además Workflows: Read and write. No escribas el PAT en la URL ni en archivos.

Opcional: Only mirror protected branches. Selecciona **Keep divergent refs** para evitar sobrescribir cambios divergentes; GitLab informa del fallo y preserva esas referencias. Revisa también las reglas de protección de ramas y permisos de la cuenta. La sincronización no copia ajustes, issues ni secretos.

## B. CI de GitLab o GitHub Actions

El job `mirror-to-github` de `.gitlab-ci.yml` está disponible manualmente en main o etiquetas, nunca se ejecuta automáticamente. En GitLab define `GITHUB_MIRROR_TOKEN` como variable masked y protected, con permisos equivalentes al PAT anterior; protege main y las etiquetas que vayas a usar. Sustituye la regla manual por automática solo después de revisar.

La alternativa `.github/workflows/mirror-from-gitlab.yml` tiene cron y ejecución manual, pero `if: false` la desactiva. Al activarla, configura secrets `GITLAB_READ_USER`, `GITLAB_READ_TOKEN` (deploy token con `read_repository`) y `GITHUB_MIRROR_TOKEN` (PAT de escritura en destino; Workflows si actualiza workflows). El workflow debe existir en la rama predeterminada del destino y también en la fuente: el espejo lo reemplaza con el contenido de GitLab.

**Riesgo de las dos alternativas CI:** `git push --mirror` fuerza referencias, elimina en destino las ausentes en origen y puede fallar ante reglas de protección. Revisa y respalda ramas y etiquetas del destino antes de usarlo; no permite preservar referencias divergentes. El job filtra por evento main/tags, pero refleja todas las referencias obtenidas, no solo main/tags. Para una sincronización limitada, usa el espejo integrado con ramas protegidas. LFS y otros metadatos requieren comprobación aparte.

Tras activar, compara `git ls-remote https://gitlab.com/braynerssj26/<repo>.git refs/heads/main` con `git ls-remote https://github.com/caos-ssj/<repo>.git refs/heads/main`: ambos hashes deben coincidir.
