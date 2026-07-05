export function createIntegrationDocTemplate(subprojectName: string): string {
  return `# ${subprojectName} — Integration Guide

## Overview

<!-- 1-2 sentence description of what this service does. -->

## Public API

<!-- Endpoints/RPCs: method, path, request/response shape. -->

## Events

<!-- Events published/consumed, with payload schema, if this service is event-driven. -->

## Auth

<!-- How a caller authenticates to this service. -->

## Required Config

<!-- Environment variables / config a caller needs to know about. -->

## Known Consumers

<!-- Which other sub-projects currently depend on this service. -->
`;
}
