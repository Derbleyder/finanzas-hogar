# 🏡 Finanzas del Hogar

App para celular (PWA instalable en Android) para controlar ingresos, gastos e inversiones en pareja.

- **Gastos del hogar** (luz, agua, arriendo…) se marcan solos como *Hogar* y se reparten según el **ingreso básico** de cada uno (ej. 70/30). Si el básico cambia, el reparto cambia desde esa fecha y el historial conserva el anterior.
- **Gastos personales** e **ingresos** de cada uno; cuánto **sobra o falta** por persona y en total, y **quién le debe a quién** para quedar a mano.
- **Periodo** que reinicia cada mes en el día elegido (1, 5, 10, 15, 20 o 25) sin borrar historial. Pagos mensuales o quincenales.
- **Lector de desprendibles y facturas**: foto → OCR en el propio celular → propone valor, fecha, categoría y salario básico.
- **Inversiones** (vehículos, ganado, CDT, acciones, inmuebles, otros) con sus gastos, venta, ganancia y ROI mensual.
- Sincronización entre los dos celulares en tiempo real (Supabase, plan gratuito).

## Seguridad
- Inicio de sesión con correo y contraseña (mín. 8 caracteres).
- Row Level Security en todas las tablas: solo los integrantes del hogar ven sus datos. Máximo 2 integrantes.
- Triggers que validan que categorías, inversiones y personas pertenezcan al mismo hogar.
- Content-Security-Policy, sin `referrer`, CSV con protección contra inyección de fórmulas.
- Las fotos se procesan en el celular; no se suben a ningún servidor.

## Puesta en marcha
1. Crear proyecto en Supabase y ejecutar `supabase/migrations/001_schema.sql` en el SQL Editor.
2. En GitHub → Settings → Secrets and variables → Actions → **Variables**: `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`.
3. Settings → Pages → Source: **GitHub Actions**. Cada push a `main` corre pruebas y publica.
4. En Supabase → Authentication → URL Configuration: agregar la URL de GitHub Pages.

## Desarrollo
```
npm install
npm test        # pruebas unitarias
npm run build
```
Sin variables de Supabase la app arranca en **modo demo** (datos solo en el dispositivo).
