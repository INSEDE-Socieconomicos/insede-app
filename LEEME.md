# INSEDE · Apps de estudio socioeconómico y administración

## Archivos
- index.html, drive.js, config.js, sw.js, manifest.webmanifest, icons/ → app de trabajadoras sociales
- admin.html → app de administración (misma carpeta; se abre en .../insede-app/admin.html)
- Todo eso se sube a GitHub Pages
- apps-script/Codigo.gs → se pega en Google Apps Script (NO se sube a GitHub)

## 1. Cuenta de Google de INSEDE
1. Crea la cuenta en accounts.google.com (ej. insede.estudios@gmail.com).
2. Con esa cuenta abre script.google.com → Nuevo proyecto → nómbralo "INSEDE Drive".
3. Borra el contenido y pega todo Codigo.gs.
4. Cambia los códigos:
   - CODIGO: el que usan las trabajadoras sociales (ej. Insede-2026-x7)
   - CODIGO_ADMIN: SOLO para administración, distinto y más largo
   - BD_ID ya apunta a la hoja "INSEDE - Base de datos" en Drive / Base de Datos. Guarda.
5. Selecciona la función "autorizar" → Ejecutar → acepta permisos (Configuración avanzada → Ir a INSEDE Drive).
6. Implementar → Nueva implementación → tipo "Aplicación web":
   - Ejecutar como: Yo   - Quién tiene acceso: Cualquier usuario
7. Copia la URL que termina en /exec y pégala en config.js → driveUrl.

## 2. Publicar en GitHub Pages
1. Crea cuenta en github.com (puede ser con el correo de INSEDE).
2. New repository → nombre: insede-app → Public → Create.
3. "uploading an existing file" → arrastra TODO el contenido de la carpeta (menos apps-script) → Commit.
4. Settings → Pages → Branch: main, carpeta / (root) → Save.
5. En 1–2 minutos queda en: https://TU-USUARIO.github.io/insede-app/

## 3. Instalar en celulares
- iPhone (Safari): abrir la liga → Compartir → "Agregar a pantalla de inicio".
- Android (Chrome): abrir la liga → menú ⋮ → "Instalar app" / "Agregar a pantalla principal".
- En la app: Resumen → Google Drive → captura el código de acceso → "Guardar y probar".

## 4. Actualizar la app
Sube los archivos cambiados al mismo repositorio y cambia VERSION en sw.js (insede-v2, v3…).
Los celulares toman la versión nueva al abrir la app con internet (a veces hay que abrirla 2 veces).

## Notas
- Los estudios y fotos se guardan en el celular y funcionan sin internet; se envían a Drive cuando haya señal.
- En Drive se crea: INSEDE - Estudios / Colegio / Clave - Nombre / (PDF, Excel, Documentos/fotos).
- El repositorio es público, pero no contiene datos de familias ni el código de acceso.

## App de administración (admin.html)
- Captura: colegio → nivel → la clave se asigna sola (prefijo + consecutivo de 3 dígitos: CAK-001…).
- Estudios: buscar, filtrar, asignar TS, fechas de entrega/recibido/pago, cancelar o borrar; descarga CSV.
- Trabajadoras sociales: claves, tarifas, estudios entregados, por recibir, por pagar; registrar pago.
- Colegios: costo por estudio y por hermano, claves por nivel.
- Resumen: por colegio y nivel, cobro a colegios vs pago a TS.
- La base vive en la hoja de Google "INSEDE - Base de datos" (pestañas Colegios, TS, Estudios).
  No cambies los nombres de las pestañas ni de los encabezados.

## Liga con la app de trabajadoras sociales
- En la app TS: escribe tu clave de TS → "Cargar estudio asignado" → llena clave, colegio, nivel, nombre, domicilio y teléfono.
- La TS solo ve sus estudios pendientes, sin pagos ni cobros.
- Al enviar el estudio a Drive, la base lo marca solo como "Recibido" con la fecha del día.
