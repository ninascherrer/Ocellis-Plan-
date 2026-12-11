import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent,
} from 'react';
import { EditorLayer } from './components/editor/EditorLayer';
import { EditorPanel } from './components/editor/EditorPanel';
import { PenIcon } from './components/Icons';
import { BarresDefilement, type PositionDefilement } from './components/BarresDefilement';
import { MapControls } from './components/MapControls';
import { PlanView, type PlanVariant } from './components/PlanView';
import { Sidebar } from './components/Sidebar';
import { ZoneDetails } from './components/ZoneDetails';
import { ZoneTags } from './components/ZoneTags';
import { useEditableConfig } from './hooks/useEditableConfig';
import { useMediaQuery } from './hooks/useMediaQuery';
import { usePanZoom, type Insets } from './hooks/usePanZoom';
import { usePlanEditor } from './hooks/usePlanEditor';
import { searchEspaces } from './lib/search';
import { buildZones, type ZoneGeom } from './lib/zones';
import PlanMaquette, { type PlanMaquetteHandle } from './maquette/PlanMaquette';
import type { CategorieId } from './types';

/** L'éditeur de zones n'est proposé qu'avec `?edition` dans l'adresse. */
const editionActivee = new URLSearchParams(window.location.search).has('edition');

function idFromHash(): string | null {
  // Format actuel « #<identifiant> » ; l'ancien « #espace=<identifiant> » reste accepté.
  const hash = decodeURIComponent(window.location.hash.slice(1));
  return hash ? hash.replace(/^espace=/, '') : null;
}

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"]') !== null;

type FocusMode = 'fly' | 'reveal';

const VARIANT_KEY = 'ocellis-plan:rendu-v2';
/** Pas de la grille de fond, en unités du plan (le plan mesure 12 carreaux de large). */
const GRID_STEP = 52;

function readVariant(): PlanVariant {
  try {
    return localStorage.getItem(VARIANT_KEY) === 'original' ? 'original' : 'dessin';
  } catch {
    return 'dessin';
  }
}

export default function App() {
  const store = useEditableConfig(editionActivee);
  const { config } = store;
  const { plan, categories } = config;
  const isDesktop = useMediaQuery('(min-width: 900px)');

  const [editorOpen, setEditorOpen] = useState(editionActivee);
  // Un lien partagé (#<identifiant>) ouvre directement la fiche correspondante.
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const id = idFromHash();
    return id && config.espaces.some((e) => e.id === id) ? id : null;
  });
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [activeCategories, setActiveCategories] = useState<Set<CategorieId>>(() => new Set());
  // La maquette illustrée est la vue d'ouverture ; l'éditeur de zones s'ouvre sur le plan 2D.
  const [variant, setVariant] = useState<PlanVariant>(() => (editionActivee ? readVariant() : '3d'));

  const changeVariant = useCallback((next: PlanVariant) => {
    setVariant(next);
    // La maquette reste la vue d'ouverture : seul le choix Dessin / Original est mémorisé.
    if (next === '3d') return;
    try {
      localStorage.setItem(VARIANT_KEY, next);
    } catch {
      // Préférence non mémorisée (navigation privée…) : sans conséquence.
    }
  }, []);

  const mapRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const editorRef = useRef<HTMLElement>(null);
  const maquetteRef = useRef<PlanMaquetteHandle>(null);
  /** Animations de la maquette : en pause par défaut si le système demande moins de mouvement ; choix mémorisé. */
  const [animationsEnPause, setAnimationsEnPause] = useState(() => {
    try {
      const v = localStorage.getItem('ocellis.animations');
      if (v) return v === 'pause';
    } catch {
      /* stockage indisponible (navigation privée, fichier local) */
    }
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  });
  /** La maquette contient-elle des personnages animés ? (sinon, pas de bouton de pause) */
  const [animationsDispo, setAnimationsDispo] = useState(false);
  const basculerAnimations = useCallback(() => {
    setAnimationsEnPause((v) => {
      try {
        localStorage.setItem('ocellis.animations', v ? 'lecture' : 'pause');
      } catch {
        /* rien à mémoriser */
      }
      return !v;
    });
  }, []);
  /** Position du plan, poussée aux barres de défilement sans re-rendre l'application. */
  const defilRef = useRef<((p: PositionDefilement) => void) | null>(null);
  const is3d = variant === '3d' && !editorOpen;
  // Le plan Dessin (SVG, caché sous la maquette) n'est construit qu'une fois la maquette affichée :
  // l'ouverture du site n'attend que ce qui se voit.
  const [dessinMonte, setDessinMonte] = useState(!is3d);
  useEffect(() => {
    if (!is3d) setDessinMonte(true);
  }, [is3d]);
  const monterDessin = useCallback(() => {
    const ric = (window as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) ric(() => setDessinMonte(true), { timeout: 2500 });
    else setTimeout(() => setDessinMonte(true), 800);
  }, []);

  const categoriesById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const zones = useMemo(() => buildZones(config.espaces), [config.espaces]);
  const zonesById = useMemo(() => new Map(zones.map((z) => [z.espace.id, z])), [zones]);
  const colorOf = useCallback(
    (zone: ZoneGeom) => categoriesById.get(zone.espace.categorie)?.couleur ?? '#7B8794',
    [categoriesById],
  );
  const selected = selectedId ? (zonesById.get(selectedId) ?? null) : null;
  const hovered = hoveredId ? (zonesById.get(hoveredId) ?? null) : null;

  // --- Recherche et filtres ---------------------------------------------------------

  const results = useMemo(() => {
    const visibles =
      activeCategories.size === 0 ? config.espaces : config.espaces.filter((e) => activeCategories.has(e.categorie));
    return searchEspaces(visibles, categories, query);
  }, [activeCategories, categories, config.espaces, query]);
  const filtering = query.trim() !== '' || activeCategories.size > 0;
  const matchIds = useMemo(() => (filtering ? new Set(results.map((e) => e.id)) : null), [filtering, results]);
  const counts = useMemo(() => {
    const map = new Map<CategorieId, number>();
    for (const espace of config.espaces) map.set(espace.categorie, (map.get(espace.categorie) ?? 0) + 1);
    return map;
  }, [config.espaces]);

  const toggleCategory = useCallback((id: CategorieId) => {
    setActiveCategories((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const clearFilters = useCallback(() => {
    setActiveCategories(new Set());
    setQuery('');
  }, []);

  // --- Vue (zoom et déplacement) ------------------------------------------------------

  /** Place occupée par les panneaux flottants, pour cadrer le plan dans la partie visible. */
  const getInsets = useCallback((): Insets => {
    const margin = 16;
    const sidebar = editorOpen ? null : sidebarRef.current;
    const panel = editorOpen ? editorRef.current : selectedId ? detailsRef.current : null;
    if (isDesktop) {
      return {
        top: margin,
        bottom: margin,
        left: sidebar ? sidebar.offsetLeft + sidebar.offsetWidth + margin : margin,
        right: panel ? panel.offsetWidth + margin * 2 : margin,
      };
    }
    const filters = sidebar?.querySelector<HTMLElement>('.filters');
    return {
      top: sidebar && filters ? sidebar.offsetTop + filters.offsetTop + filters.offsetHeight + 8 : margin,
      bottom: panel ? panel.offsetHeight + margin : 72,
      left: 8,
      right: 8,
    };
  }, [editorOpen, isDesktop, selectedId]);

  const panZoom = usePanZoom(mapRef, { contentWidth: plan.largeur, contentHeight: plan.hauteur, getInsets });
  const { focusBox, reveal, fitAll, zoomBy, size, animateTo } = panZoom;

  // --- Sélection ----------------------------------------------------------------------

  const pendingFocus = useRef<FocusMode | null>(selectedId ? 'fly' : null);
  const select = useCallback((id: string | null, focus: FocusMode | null = null) => {
    pendingFocus.current = id ? focus : null;
    setSelectedId(id);
  }, []);

  // Le recadrage attend que le plan soit mesuré et que le panneau de détails soit rendu,
  // car sa taille compte dans les marges.
  const ready = size.width > 0;
  useEffect(() => {
    const focus = pendingFocus.current;
    if (!ready || !selected || !focus) return;
    pendingFocus.current = null;
    if (is3d) {
      if (focus === 'fly') maquetteRef.current?.focus(selected);
    } else if (focus === 'fly') focusBox(selected.box);
    else reveal(selected.box);
  }, [ready, selected, focusBox, reveal, is3d]);

  // Commandes de vue : elles pilotent la caméra 3D ou le plan 2D selon la vue affichée.
  const zoomView = useCallback(
    (factor: number) => (is3d ? maquetteRef.current?.zoomBy(factor) : zoomBy(factor)),
    [is3d, zoomBy],
  );
  const resetView = useCallback(() => (is3d ? maquetteRef.current?.reset() : fitAll()), [is3d, fitAll]);

  // Barres de défilement, vue Dessin / Original : 0 = bord haut / gauche du plan au bord de la zone libre.
  const mesure2d = () => {
    const m = getInsets();
    const v = panZoom.view;
    // Barres toujours utilisables : le plan peut glisser jusqu'à ce que son bord atteigne le
    // milieu de la zone libre (une demi-zone de marge de chaque côté), quel que soit le zoom.
    const axe = (debutLibre: number, libre: number, taille: number, origine: number) => {
      const course = Math.max(taille, 1);
      const debut = origine - libre / 2;
      return { course, debutLibre, libre, t: (debutLibre - debut) / course, part: libre / (course + libre) };
    };
    return {
      x: axe(m.left, size.width - m.left - m.right, plan.largeur * v.k, v.x),
      y: axe(m.top, size.height - m.top - m.bottom, plan.hauteur * v.k, v.y),
    };
  };
  const positionner2d = (axe: 'x' | 'y', t: number) => {
    const m = mesure2d()[axe];
    animateTo({ ...panZoom.view, [axe]: m.debutLibre - t * m.course + m.libre / 2 }, 0);
  };
  useEffect(() => {
    if (is3d || !size.height) return;
    const { x, y } = mesure2d();
    const b = (v: number) => Math.min(1, Math.max(0, v));
    defilRef.current?.({ x: { t: b(x.t), part: x.part }, y: { t: b(y.t), part: y.part } });
  });

  // Lien partageable : #<identifiant>
  useEffect(() => {
    const hash = selectedId ? `#${encodeURIComponent(selectedId)}` : '';
    if (window.location.hash !== hash) {
      history.replaceState(null, '', hash || `${window.location.pathname}${window.location.search}`);
    }
  }, [selectedId]);

  useEffect(() => {
    const openFromHash = () => {
      const id = idFromHash();
      if (id && zonesById.has(id)) select(id, 'fly');
    };
    window.addEventListener('hashchange', openFromHash);
    return () => window.removeEventListener('hashchange', openFromHash);
  }, [select, zonesById]);

  const selectFly = useCallback((id: string) => select(id, 'fly'), [select]);

  const editor = usePlanEditor({
    store,
    active: editorOpen,
    scale: panZoom.view.k,
    screenToPlan: panZoom.screenToPlan,
    selectedId,
    setSelectedId: select,
  });

  const onZoneClick = useCallback(
    (id: string) => {
      if (editorOpen) return select(id);
      if (is3d) return select(id);
      // Sur mobile, une zone trop petite à l'écran est agrandie ; sinon la vue bouge le moins possible.
      const zone = zonesById.get(id);
      const k = panZoom.view.k;
      const small = zone && Math.max(zone.box.maxX - zone.box.minX, zone.box.maxY - zone.box.minY) * k < 90;
      select(id, !isDesktop && small ? 'fly' : 'reveal');
    },
    [editorOpen, is3d, isDesktop, panZoom.view.k, select, zonesById],
  );

  // Un clic sur le fond du plan (hors zone et hors poignée) ferme la sélection.
  const onMapClick = (event: MouseEvent) => {
    const target = event.target as Element;
    if (editor.drawing || target.closest('[data-zone-id], [data-no-pan]')) return;
    select(null);
  };

  // --- Raccourcis clavier communs -----------------------------------------------------

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '+' || event.key === '=') zoomView(1.5);
      else if (event.key === '-' || event.key === '_') zoomView(1 / 1.5);
      else if (event.key === '0') resetView();
      else if (event.key === 'Escape' && !editorOpen) select(null);
      else if (event.key === '/' && !editorOpen) {
        event.preventDefault();
        sidebarRef.current?.querySelector('input')?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editorOpen, resetView, select, zoomView]);

  const appClasses = ['app'];
  if (editorOpen) appClasses.push('is-editing');
  if (selected && !editorOpen) appClasses.push('has-details');
  if (is3d) appClasses.push('is-3d');

  return (
    <div className={appClasses.join(' ')}>
      <main
        ref={mapRef}
        className="map"
        onClick={onMapClick}
        aria-label="Plan interactif"
        style={
          {
            '--grid-size': `${GRID_STEP * panZoom.view.k}px`,
            '--grid-x': `${panZoom.view.x}px`,
            '--grid-y': `${panZoom.view.y}px`,
          } as CSSProperties
        }
      >
        {(dessinMonte || !is3d) && (
          <PlanView
            plan={plan}
            view={panZoom.view}
            zones={zones}
            colorOf={colorOf}
            selectedId={selectedId}
            hoveredId={hoveredId}
            matchIds={editorOpen ? null : matchIds}
            variant={variant === '3d' ? 'dessin' : variant}
            editing={editorOpen}
            onZoneClick={onZoneClick}
            onZoneHover={setHoveredId}
            onZonePointerDown={editorOpen ? editor.onZonePointerDown : undefined}
            svgProps={
              editorOpen
                ? {
                    onPointerMove: editor.onPointerMove,
                    onPointerUp: editor.onPointerUp,
                    onPointerCancel: editor.onPointerUp,
                    onPointerLeave: editor.onPointerLeave,
                  }
                : undefined
            }
          >
            {editorOpen && (
              <EditorLayer editor={editor} plan={plan} scale={panZoom.view.k} color={selected ? colorOf(selected) : '#010d2d'} />
            )}
          </PlanView>
        )}
        <ZoneTags
          view={panZoom.view}
          hovered={isDesktop && !editor.drawing ? hovered : null}
          selected={editorOpen ? null : selected}
          colorOf={colorOf}
        />
        {is3d && (
          <PlanMaquette
            ref={maquetteRef}
            onDefilement={(p) => defilRef.current?.(p)}
            zones={zones}
            colorOf={colorOf}
            selectedId={selectedId}
            hoveredId={hoveredId}
            matchIds={matchIds}
            onZoneClick={onZoneClick}
            onZoneHover={setHoveredId}
            onBackgroundClick={() => select(null)}
            getInsets={getInsets}
            isDesktop={isDesktop}
            animations={!animationsEnPause}
            onPremiereImage={monterDessin}
            onAnimationsDisponibles={setAnimationsDispo}
          />
        )}
      </main>

      {!editorOpen && (
        <Sidebar
          panelRef={sidebarRef}
          plan={plan}
          categories={categories}
          counts={counts}
          results={results}
          total={config.espaces.length}
          query={query}
          onQueryChange={setQuery}
          activeCategories={activeCategories}
          onToggleCategory={toggleCategory}
          onClearFilters={clearFilters}
          selectedId={selectedId}
          onSelect={selectFly}
          onHover={setHoveredId}
          isDesktop={isDesktop}
          maquette={is3d}
        />
      )}

      {!editorOpen && selected && (
        <ZoneDetails
          panelRef={detailsRef}
          espace={selected.espace}
          categorie={categoriesById.get(selected.espace.categorie)}
          onClose={() => select(null)}
          onFocus={() => (is3d ? maquetteRef.current?.focus(selected) : focusBox(selected.box))}
        />
      )}

      {!editorOpen && (
        <BarresDefilement
          abonnement={defilRef}
          onChange={(axe, t) => (is3d ? maquetteRef.current?.positionner(axe, t) : positionner2d(axe, t))}
        />
      )}

      <MapControls
        onZoomIn={() => zoomView(1.5)}
        onZoomOut={() => zoomView(1 / 1.5)}
        onReset={resetView}
        onRotate={is3d ? (sens) => maquetteRef.current?.rotate(sens) : undefined}
        variant={editorOpen && variant === '3d' ? 'dessin' : variant}
        onVariantChange={changeVariant}
        allow3d={!editorOpen}
        animations={is3d && animationsDispo ? { enPause: animationsEnPause, onToggle: basculerAnimations } : undefined}
      />

      {editionActivee &&
        (editorOpen ? (
          <EditorPanel
            panelRef={editorRef}
            store={store}
            editor={editor}
            onSelect={(id) => select(id, id ? 'reveal' : null)}
            onClose={() => setEditorOpen(false)}
          />
        ) : (
          <button type="button" className="editor-toggle" data-no-pan onClick={() => setEditorOpen(true)}>
            <PenIcon width={16} height={16} />
            Éditer les zones
          </button>
        ))}
    </div>
  );
}
