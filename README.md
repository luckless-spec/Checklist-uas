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

## Instalar
- **iPhone:** abrir la web en Safari → Compartir → *Añadir a pantalla de inicio*.
- **Android:** abrir la web en Chrome → menú ⋮ → *Instalar aplicación*.

## Fuentes de datos
- Zonas geográficas UAS: ENAIRE (servAIS, mismo servicio que drones.enaire.es). Información orientativa: compruebe siempre drones.enaire.es y los NOTAM.
- Cartografía: IGN Base y PNOA © Instituto Geográfico Nacional.
- Población (apartado 0.9): malla JRC-GEOSTAT 2018 de Eurostat/GISCO (celdas de 1 km², EPSG:3035), © Comisión Europea – JRC / Eurostat. `data/pop2018.bin` es un recorte de Extremadura y unos 15 km alrededor (Uint16 LE, 377 × 412 celdas, origen x0 = 2 745 000, y superior = 2 147 000, fila 0 al norte). Se incluye en la app y funciona sin conexión. La densidad máxima es la de la celda más poblada que toca la zona de vuelo (geografía + contingencia + margen por riesgo en tierra); la media del área adyacente se pondera por la superficie de cada celda dentro de la corona.
