# Checklist UAS · Agentes del Medio Natural

App web instalable (PWA) para cumplimentar los 5 formatos de verificación de vuelos UAS (Edición 3):

1. Planificación operacional (con capturas ENAIRE Drones y satélite y evaluación de zonas UAS)
2. Prevuelo operacional
3. Prevuelo UAS
4. Postvuelo UAS
5. Postvuelo operacional

Los PDF se exportan escribiendo sobre los formatos originales (`templates/`), por separado o todos juntos.
No deja exportar con campos sin rellenar. Firma con el dedo. Los datos se guardan solo en el teléfono.

Los apartados marcados **STS** (solo categoría específica) y **FTS** (solo vuelos con paracaídas y FTS)
se ocultan y quedan en blanco cuando no proceden, según el CONOPS y la casilla «Vuelo con paracaídas y FTS».

Si cambian las plantillas PDF, regenerar las posiciones con `python3 tools/gen_positions.py` (requiere `pypdf`).

## Instalar
- **iPhone:** abrir la web en Safari → Compartir → *Añadir a pantalla de inicio*.
- **Android:** abrir la web en Chrome → menú ⋮ → *Instalar aplicación*.

## Fuentes de datos
- Zonas geográficas UAS: ENAIRE (servAIS, mismo servicio que drones.enaire.es). Información orientativa: compruebe siempre drones.enaire.es y los NOTAM.
- Cartografía: IGN Base y PNOA © Instituto Geográfico Nacional.
