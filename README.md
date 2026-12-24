# Checklist UAS · Agentes del Medio Natural

App web instalable (PWA) para cumplimentar los 5 formatos de verificación de vuelos UAS (Edición 4):

1. Planificación operacional (con capturas ENAIRE Drones y satélite y evaluación de zonas UAS)
2. Prevuelo operacional
3. Prevuelo UAS
4. Postvuelo UAS
5. Postvuelo operacional

Los PDF se exportan escribiendo sobre los formatos originales (`templates/`), por separado o todos juntos.
No deja exportar con campos sin rellenar. Firma con el dedo. Los datos se guardan solo en el teléfono.

Los apartados marcados **STS** (solo categoría específica) y **FTS** (solo vuelos con FTS, con o sin paracaídas)
se ocultan y quedan en blanco cuando no proceden, según el CONOPS y la casilla «Vuelo con FTS (con o sin paracaídas)».
En el prevuelo UAS (03), los bloques 13.1–13.2 (paracaídas Dronavia Kronos) y 13.3–13.4 (FTS de clase C6 del Matrice 4TD)
se imprimen como N/A automáticamente si no se usa ninguna aeronave de ese modelo.

Si cambian las plantillas PDF, regenerar las posiciones con `python3 tools/gen_positions.py` (requiere `pypdf`).

## Documentación (pestaña inferior)
Solo para consulta: no influye en las operaciones ni en los formatos. Reúne los documentos que se portan en vuelo
(registros de operador, carnés de piloto y de radiofonista, pólizas de RC (una para Mavic 3 Thermal y Matrice 350 RTK, otra para Matrice 4TD), autorización en ENP, EARO de la LER 86A,
acuerdos con el INFOEX, coordinaciones con aeródromos, helipuertos e hidropuertos, y el Manual de Operaciones y las ConOps).
- Manuales y ConOps no caducan: su fila muestra la edición y revisión.
- En los PDF de 6 páginas o más, el visor tiene una barra con la página actual (se escribe otra para ir a ella) y **Buscar**,
  que busca en todo el texto sin distinguir mayúsculas ni tildes y lleva a la página de cada resultado.
- Cada documento muestra su estado: **En vigor**, **Caduca pronto** (quedan 30 días o menos), **Caducado** o **Sin archivo**.
  La pestaña lleva un número rojo con los que caducan pronto o han caducado.
- Visor a pantalla completa sin conexión (PDF con pdf.js, página a página) y botón «Presentar documentación» con los obligatorios.
- **Los archivos se guardan solo en el teléfono** (IndexedDB). Nunca se suben a este repositorio, que es público.
- Para pasarlos a otro teléfono: «Exportar paquete» / «Importar paquete» (archivo `.uasdocs`).
  `tools/pack_docs.py` crea un paquete a partir de una lista JSON y los PDF (la lista y los PDF no se guardan aquí).

## Flota de drones (formatos 03 y 04)
Los números de serie de los drones **no están en este repositorio**: ni en el código ni en las plantillas
`templates/03.pdf` y `templates/04.pdf`, a las que se les ha quitado el texto impreso de esos números.
Cada casilla de AERONAVE se identifica por su posición en el formulario (`M350_1`, `M3T_01`…`M3T_25`, `M4TD_1`…).
La fila con `M3T_25` (dron 7) se ha añadido a las plantillas porque faltaba en el formato: es una copia de una fila de Mavic,
con una sola casilla, y lo que queda por debajo en la página 1 baja 12,5 pt.
- El número de serie y el número de dron de cada casilla se guardan solo en el teléfono. Llegan con el paquete
  privado de documentación (`.uasdocs`, campo `flota`) o se escriben en **Ajustes › Flota**.
- Al rellenar los formatos 03 y 04 se ve «Dron N» y su número de serie; al exportar, la app escribe cada número
  de serie en su sitio (`tools/uas_texto.json`: centro, línea base, tamaño y negrita), igual que el formulario oficial.
- Sin la flota cargada no se pueden exportar los formatos 03 y 04.

## Instalar
- **iPhone:** abrir la web en Safari → Compartir → *Añadir a pantalla de inicio*.
- **Android:** abrir la web en Chrome → menú ⋮ → *Instalar aplicación*.

## Fuentes de datos
- Zonas geográficas UAS: ENAIRE (servAIS, mismo servicio que drones.enaire.es). Información orientativa: compruebe siempre drones.enaire.es y los NOTAM.
- Cartografía: IGN Base y PNOA © Instituto Geográfico Nacional.
- Visor de PDF: pdf.js 4.10.38 (Mozilla, licencia Apache 2.0) en `vendor/pdfjs/`.
- Población (apartado 0.9): malla JRC-GEOSTAT 2018 de Eurostat/GISCO (celdas de 1 km², EPSG:3035), © Comisión Europea – JRC / Eurostat. `data/pop2018.bin` es un recorte de Extremadura y unos 15 km alrededor (Uint16 LE, 377 × 412 celdas, origen x0 = 2 745 000, y superior = 2 147 000, fila 0 al norte). Se incluye en la app y funciona sin conexión. La densidad máxima es la de la celda más poblada que toca la zona de vuelo (geografía + contingencia + margen por riesgo en tierra); la media del área adyacente se pondera por la superficie de cada celda dentro de la corona.
