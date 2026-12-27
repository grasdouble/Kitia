import {
  addCatalog,
  addCatalogFromPreset,
  editCatalog,
  exportCatalogConfiguration,
  getCatalogStatuses,
  importCatalogConfiguration,
  refreshAllCatalogs,
  refreshCatalog,
  removeCatalog,
} from '@grasdouble/kitia-application/catalog-management';
import { CATALOG_PRESETS } from '@grasdouble/kitia-domain/catalog-management';

const routePath = '/api/catalog-management';
const refreshPath = `${routePath}/refresh`;
const refreshAllPath = `${routePath}/refresh-all`;
const presetPath = `${routePath}/preset`;
const presetsPath = `${routePath}/presets`;
const configurationPath = `${routePath}/configuration`;

function errorResponse(error, status = 500) {
  return Response.json({ error: error.message }, { status });
}

function isCatalogPath(pathname) {
  return (
    pathname === routePath ||
    pathname === refreshPath ||
    pathname === refreshAllPath ||
    pathname === presetPath ||
    pathname === presetsPath ||
    pathname === configurationPath
  );
}

async function getCatalogList(_request, dependencies, url) {
  return Response.json(await getCatalogStatuses({ query: url.searchParams.get('q') ?? '' }, dependencies));
}

async function refreshAll(_request, dependencies) {
  return Response.json(await refreshAllCatalogs({}, dependencies));
}

async function refreshOne(request, dependencies) {
  const { id } = await request.json();
  return Response.json(await refreshCatalog(id, dependencies));
}

async function addOne(request, dependencies) {
  return Response.json(await addCatalog(await request.json(), dependencies));
}

async function addPreset(request, dependencies) {
  const { id } = await request.json();
  return Response.json(await addCatalogFromPreset(id, dependencies));
}
async function listPresets() {
  return Response.json(CATALOG_PRESETS);
}

async function exportConfiguration(_request, dependencies) {
  return Response.json(await exportCatalogConfiguration({}, dependencies));
}

async function importConfiguration(request, dependencies) {
  return Response.json(await importCatalogConfiguration(await request.json(), dependencies));
}

async function editOne(request, dependencies) {
  const { id, changes } = await request.json();
  return Response.json(await editCatalog(id, changes, dependencies));
}

async function removeOne(request, dependencies) {
  const { id } = await request.json();
  return Response.json(await removeCatalog(id, dependencies));
}

const catalogMethods = {
  GET: getCatalogList,
  POST: addOne,
  PATCH: editOne,
  DELETE: removeOne,
};

const catalogActions = new Map([
  [`${presetPath}:POST`, addPreset],
  [`${presetsPath}:GET`, listPresets],
  [`${configurationPath}:GET`, exportConfiguration],
  [`${configurationPath}:POST`, importConfiguration],
  [`${refreshAllPath}:POST`, refreshAll],
  [`${refreshPath}:POST`, refreshOne],
]);

function catalogHandler(pathname, method) {
  return pathname === routePath ? catalogMethods[method] : catalogActions.get(`${pathname}:${method}`);
}

export function createCatalogManagementRoute(dependencies) {
  return async function handleCatalogManagementRequest(request) {
    const url = new URL(request.url);
    if (!isCatalogPath(url.pathname)) return new Response('Not found', { status: 404 });
    const handle = catalogHandler(url.pathname, request.method);
    if (!handle) return new Response('Method not allowed', { status: 405 });
    try {
      return await handle(request, dependencies, url);
    } catch (error) {
      return errorResponse(error);
    }
  };
}
