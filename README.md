# Mis Estudios 📚

App web para estudiar con tus propios apuntes.

- **Asignaturas y temas**, con la **fecha del examen** y cuenta atrás.
- **Fotos y documentos de los apuntes** (PDF, Word, PowerPoint, texto): la IA los pasa a texto (se puede corregir). Los PDF escaneados se leen página a página como fotos.
- **Resumen** completo, **resumen solo de lo que pidas** y **explicaciones a fondo** (paso a paso, analogía, ejemplo resuelto, trampas típicas, cómo lo preguntan y preguntas para comprobar), con dudas encadenadas.
- **Ejercicios**: foto del enunciado → te lo explica; foto de tu solución → te lo corrige con nota orientativa.
- **Plan de estudio hasta el examen**: temas repartidos día a día, repasos espaciados, ejercicios y simulacro final.
- **Test del día**: 10 preguntas tipo test sobre lo que has estudiado ese día, con explicación de cada fallo. También test por tema y simulacro de examen.

## Cómo está hecha

| Parte | Dónde |
|---|---|
| Web (HTML + JS) | `index.html`, `app.js` — publicada en Render como sitio estático |
| Base de datos, cuentas y fotos | Supabase (tablas `estudio_*` y almacén privado `estudio-fotos`), ver `supabase/schema.sql` |
| IA | Función de Supabase `estudio-ia` con Google Gemini (plan gratis, secreto `GEMINI_API_KEY`) |
