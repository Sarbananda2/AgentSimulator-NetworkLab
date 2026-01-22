# Agent Simulator - NetworkCloud API Testing Tool

## Overview

This is a full-stack web application for simulating network agents that interact with a NetworkCloud API. The tool enables testing of agent operations including heartbeats, device syncing, and agent registration. Built with a React frontend and Express backend, it provides a developer-friendly interface for API testing workflows.

## User Preferences

Preferred communication style: Simple, everyday language.

## System Architecture

### Frontend Architecture
- **Framework**: React 18 with TypeScript
- **Routing**: Wouter (lightweight React router)
- **State Management**: TanStack React Query for server state and caching
- **Form Handling**: React Hook Form with Zod validation schemas
- **UI Components**: shadcn/ui component library built on Radix UI primitives
- **Styling**: Tailwind CSS with CSS variables for theming (light/dark mode support)
- **Build Tool**: Vite for development and production builds

The frontend follows a component-based architecture with:
- Pages in `client/src/pages/`
- Reusable UI components in `client/src/components/ui/`
- Custom hooks in `client/src/hooks/`
- Shared utilities and types in `client/src/lib/`

### Backend Architecture
- **Framework**: Express 5 with TypeScript
- **Runtime**: Node.js with tsx for TypeScript execution
- **API Pattern**: RESTful API with `/api` prefix for all routes
- **Storage Layer**: Abstracted storage interface (`IStorage`) with in-memory implementation (`MemStorage`)
  - Designed for easy swap to database-backed storage

The backend structure:
- `server/index.ts` - Express app setup, middleware configuration
- `server/routes.ts` - API route definitions
- `server/storage.ts` - Data persistence abstraction
- `server/vite.ts` - Vite dev server integration for development
- `server/static.ts` - Static file serving for production

### Data Layer
- **ORM**: Drizzle ORM with PostgreSQL dialect
- **Schema Definition**: `shared/schema.ts` using Drizzle's schema builder
- **Validation**: drizzle-zod for automatic Zod schema generation from database schemas
- **Migrations**: Drizzle Kit for schema migrations (output to `/migrations`)

Current schema includes a basic users table with id, username, and password fields.

### Build System
- **Development**: Vite dev server with HMR, proxied through Express
- **Production**: 
  - Frontend: Vite builds to `dist/public`
  - Backend: esbuild bundles server code to `dist/index.cjs`
  - Dependencies are selectively bundled to optimize cold start times

### Path Aliases
- `@/*` → `client/src/*`
- `@shared/*` → `shared/*`
- `@assets/*` → `attached_assets/*`

## External Dependencies

### Database
- **PostgreSQL**: Primary database (requires `DATABASE_URL` environment variable)
- **connect-pg-simple**: PostgreSQL session store for Express sessions

### UI/Component Libraries
- **Radix UI**: Full suite of accessible, unstyled UI primitives
- **shadcn/ui**: Pre-built component configurations using Radix + Tailwind
- **Lucide React**: Icon library
- **embla-carousel-react**: Carousel component
- **cmdk**: Command palette component
- **vaul**: Drawer component
- **react-day-picker**: Date picker component
- **recharts**: Charting library

### Form & Validation
- **react-hook-form**: Form state management
- **@hookform/resolvers**: Zod resolver for react-hook-form
- **zod**: Schema validation
- **zod-validation-error**: Human-readable Zod error messages

### Development Tools
- **Replit Plugins**: 
  - `@replit/vite-plugin-runtime-error-modal` - Error overlay
  - `@replit/vite-plugin-cartographer` - Development tooling
  - `@replit/vite-plugin-dev-banner` - Development banner