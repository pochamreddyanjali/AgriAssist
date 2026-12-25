# React + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and [`typescript-eslint`](https://typescript-eslint.io) in your project.

## In-app notifications

Authenticated clients synchronize reminder notifications through
`POST /api/notifications/sync`. The application also synchronizes while it is
open and visible, once per minute, and when it becomes visible again. Repeated
and concurrent synchronization requests are deduplicated by the database.
Upcoming alerts are emitted within 24 hours of the stored UTC schedule; a due
alert is used until the reminder has been overdue for more than 60 minutes,
after which it is represented by an overdue alert.

This is request-driven delivery, not a background notification worker. Alerts
are not delivered in real time while the application is closed; reminders are
evaluated the next time an authenticated client opens the application.
