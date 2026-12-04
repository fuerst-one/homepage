"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher";
import { LogoMark } from "../LogoMark";
import { recordVisitorInteraction } from "../VisitorProfile/profileStore";
import { useLocale } from "../i18n/LocaleProvider";
import { localizedLinkPath } from "@homepage/content/i18n";
import Link from "../i18n/LocalizedLink";
import {
  FormEvent,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react";
import { ArrowUp, LoaderCircle, Pause, Play } from "lucide-react";
import { FrameBounds } from "../Plasma/types";
import { useInterval } from "../Plasma/useInterval";
import {
  LANDING_CHARACTERS,
  PLASMA_LANDING_LENS_SCALE,
} from "../Plasma/constants";
import { PlasmaCanvas, PlasmaCanvasHandle } from "../Plasma/PlasmaCanvas";
import { LabelOverlay } from "../Plasma/LabelOverlay";
import { getLabelPlacementAtPoint } from "../Plasma/getLabelGroupPlacements";
import { useResponsiveMetrics } from "../Plasma/useResponsiveMetrics";
import { createHeroPreviewController } from "./createHeroPreviewController";
import { getDistanceReaction } from "./getDistanceReaction";
import { NEUTRAL_PLASMA_MOTION } from "../Plasma/motion";
import {
  LandingCommand,
  resolveExplicitCommand,
  getLocalizedSuggestions,
  localizeCommand,
} from "./commands";
import {
  searchProjectIndex,
  SearchFilter,
  SearchProject,
  SearchSuggestion,
  resolveSearchDestination,
} from "./projectSearch";
import { useProjectSearch } from "./useProjectSearch";
import { ProjectSearchResults } from "./ProjectSearchResults";
import { knowledgeFallback } from "../../lib/knowledgeFallback";
import type { KnowledgeAction } from "@homepage/content/knowledge";
import { useKnowledgeAssistant } from "./useKnowledgeAssistant";
import { getAssistantSubmitAction } from "./getAssistantSubmitAction";
import { parseKnowledgeConsent } from "../../lib/knowledgeConsent";
import { useSearchReport } from "../Analytics/InteractionTracker";
import "./landing.css";
import "./knowledge.css";

const LandingShape = dynamic(() => import("./LandingShape"), { ssr: false });
const KnowledgeAssistant = dynamic(() => import("./KnowledgeAssistant"), {
  ssr: false,
});
const KnowledgeConsentDialog = dynamic(
  () => import("./KnowledgeConsentDialog"),
  { ssr: false },
);
const BRAND_PLACEMENTS = [
  {
    row: 0,
    startCol: 0,
    label: {
      label: "FUERST.ONE",
      href: "/projects",
      glitch: true,
      style: { fontWeight: 700 },
    },
  },
];
const EMPTY_SEARCH = { projects: [], suggestions: [] };
type DisplaySuggestion = LandingCommand | SearchSuggestion;

export const PlasmaLanding = ({
  headline = "A little curiosity goes a long way.",
  assistantEnabled: assistantReleased = false,
}: {
  headline?: string;
  assistantEnabled?: boolean;
}) => {
  const locale = useLocale();
  const de = locale === "de";
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const SUGGESTIONS = useMemo(() => getLocalizedSuggestions(locale), [locale]);
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<PlasmaCanvasHandle>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const { cellSize, fontPx } = useResponsiveMetrics();
  const lensOriginRef = useRef({ x: 0, y: 0 });
  const lensTargetRef = useRef<{ x: number; y: number } | null>(null);
  const lensPositionRef = useRef<{ x: number; y: number } | null>(null);
  const distanceCursorRef = useRef<{ x: number; y: number } | null>(null);
  const motionRef = useRef({ ...NEUTRAL_PLASMA_MOTION });
  const [showIcon, setShowIcon] = useState(false);
  const [shapeMounted, setShapeMounted] = useState(false);
  const [shapeReady, setShapeReady] = useState(false);
  const heroPreviewRef = useRef<ReturnType<
    typeof createHeroPreviewController
  > | null>(null);
  const discoveryRef = useRef<HTMLDivElement>(null);
  const submittedTurn = useRef(0);
  const suppressChatResume = useRef(false);
  const [bounds, setBounds] = useState<FrameBounds | null>(null);
  const [backdropReady, setBackdropReady] = useState(false);
  const [introStep, setIntroStep] = useState(0);
  const [brandOffset, setBrandOffset] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [interactionTarget, setInteractionTarget] =
    useState<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [visible, setVisible] = useState(true);
  const [focused, setFocused] = useState(false);
  const [input, setInput] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const [chatOpen, setChatMode] = useState(false);
  const assistant = useKnowledgeAssistant(assistantReleased);
  const assistantEnabled = assistant.enabled;
  const chatMode = assistantEnabled && chatOpen;
  const consent = assistant.consent;
  const assistantState = {
    enabled: assistantEnabled,
    available: assistant.available,
    chatOpen: chatMode,
    declined: consent.declined,
    reaskable: consent.reaskable,
  };
  const canAsk =
    getAssistantSubmitAction({
      ...assistantState,
      consented: !!consent.receipt,
    }) !== "search";
  const askAssistant = assistant.ask;
  const suggestAssistantProjects = assistant.suggest;
  const [consentQuestion, setConsentQuestion] = useState<string | null>(null);
  const queuedQuestion = useRef<string | null>(null);
  const hadConsent = useRef(false);
  const [assistantProject, setAssistantProject] = useState<string | null>(null);
  const [assistantShowProjects, setAssistantShowProjects] = useState(false);
  const [searchFilter, setSearchFilter] = useState<SearchFilter>();
  const [previewProject, setPreviewProject] = useState<SearchProject | null>(
    null,
  );
  const [status, setStatus] = useState("");
  const hasQuery = Boolean(input.trim());
  const {
    index: searchIndex,
    loading: searchLoading,
    error: searchError,
    retry: retrySearch,
  } = useProjectSearch(focused || hasQuery);
  const search = useMemo(
    () =>
      searchIndex && hasQuery
        ? searchProjectIndex(searchIndex, input, searchFilter)
        : EMPTY_SEARCH,
    [searchIndex, hasQuery, input, searchFilter],
  );
  const explicitCommand = useMemo(() => {
    if (!hasQuery || searchFilter) return null;
    const command = resolveExplicitCommand(input, locale);
    return command ? localizeCommand(command, locale) : null;
  }, [hasQuery, input, searchFilter, locale]);
  const suggestions: DisplaySuggestion[] = useMemo(
    () =>
      !hasQuery
        ? SUGGESTIONS
        : explicitCommand
          ? [explicitCommand]
          : search.suggestions,
    [hasQuery, explicitCommand, search.suggestions, SUGGESTIONS],
  );
  useSearchReport(
    "landing",
    hasQuery && !explicitCommand ? input : "",
    search.suggestions.length,
  );
  const currentIndex = Math.min(
    activeIndex,
    Math.max(0, suggestions.length - 1),
  );
  const active = suggestions[currentIndex] ?? SUGGESTIONS[0];
  const shownShape = previewProject?.shape ?? active.shape;
  const suggestionsId = useId();
  const showDiscovery =
    !chatMode &&
    (hasQuery || Boolean(assistantProject) || assistantShowProjects);
  const shownProjects =
    assistantProject && searchIndex
      ? searchIndex.projects.filter(
          (project) => project.id === assistantProject,
        )
      : assistantShowProjects
        ? (searchIndex?.projects ?? [])
        : explicitCommand
          ? []
          : search.projects;
  const discoveryChoices = suggestions.filter(
    (suggestion) =>
      hasQuery && (!("kind" in suggestion) || suggestion.kind === "keyword"),
  );
  useEffect(() => {
    if (!showDiscovery) return;
    const update = () => {
      const slot = discoveryRef.current;
      const header = containerRef.current?.querySelector(".landing-header");
      if (!slot || !header) return;
      const available =
        slot.getBoundingClientRect().bottom -
        Math.max(16, header.getBoundingClientRect().bottom) -
        20;
      slot.style.setProperty(
        "--discovery-height",
        `${Math.max(50, Math.min(260, available / 2))}px`,
      );
    };
    update();
    const observer = new ResizeObserver(update);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [showDiscovery]);
  const loadingSuggestions = !chatMode && searchLoading && !explicitCommand;
  const busy = loadingSuggestions || navigating;
  const progress = navigating
    ? de
      ? "Seite wird geöffnet …"
      : "Opening page…"
    : loadingSuggestions
      ? de
        ? "Vorschläge werden geladen …"
        : "Loading suggestions…"
      : "";
  const paused = !isPlaying;
  const isShapeMode = showIcon && shapeReady;
  const brandPositioned = brandOffset !== null;
  const brandRevealed = introStep >= 1;
  const uiRevealed = introStep >= 2;
  useEffect(() => {
    if (!backdropReady || !brandPositioned) return;
    if (reducedMotion) {
      setIntroStep(2);
      return;
    }
    const brandTimer = window.setTimeout(
      () => setIntroStep((step) => Math.max(step, 1)),
      180,
    );
    const uiTimer = window.setTimeout(() => setIntroStep(2), 760);
    return () => {
      window.clearTimeout(brandTimer);
      window.clearTimeout(uiTimer);
    };
  }, [backdropReady, brandPositioned, reducedMotion]);
  useEffect(() => {
    if (backdropReady) return;
    // Decorative graphics must never indefinitely block navigation or search.
    const timer = window.setTimeout(() => setBackdropReady(true), 4000);
    return () => window.clearTimeout(timer);
  }, [backdropReady]);
  const onBackdropFirstFrame = useCallback(() => setBackdropReady(true), []);
  const renderBackdrop = useCallback(() => {
    const handle = canvasRef.current;
    if (!handle) return;
    const target = reducedMotion
      ? lensOriginRef.current
      : (lensTargetRef.current ?? lensOriginRef.current);
    const position = reducedMotion
      ? { ...target }
      : (lensPositionRef.current ?? { ...target });
    position.x += (target.x - position.x) * 0.16;
    position.y += (target.y - position.y) * 0.16;
    lensPositionRef.current = position;
    handle.setLensScale(PLASMA_LANDING_LENS_SCALE);
    handle.setCursor(position.x, position.y);
    const motion =
      bounds && !showIcon && !reducedMotion && isPlaying
        ? getDistanceReaction({
            cursor: distanceCursorRef.current,
            origin: lensOriginRef.current,
            bounds,
            calmRadius: Math.max(12, 100 / cellSize),
          })
        : NEUTRAL_PLASMA_MOTION;
    const smoothed = motionRef.current;
    const reactionDisabled = showIcon || reducedMotion || !isPlaying;
    for (const key of ["glitchFrequency", "brightness"] as const) {
      if (reactionDisabled) {
        smoothed[key] = NEUTRAL_PLASMA_MOTION[key];
        continue;
      }
      smoothed[key] += (motion[key] - smoothed[key]) * 0.12;
      if (Math.abs(motion[key] - smoothed[key]) < 0.001)
        smoothed[key] = motion[key];
    }
    backdropRef.current?.style.setProperty(
      "--plasma-brightness",
      String(smoothed.brightness),
    );
    handle.renderPlasma(smoothed);
  }, [reducedMotion, bounds, showIcon, isPlaying, cellSize]);
  const onBackdropReady = useCallback(
    (canvas: HTMLCanvasElement | null) => {
      if (canvas) renderBackdrop();
    },
    [renderBackdrop],
  );
  const getGlitchIntensity = useCallback(
    () => canvasRef.current?.getGlitchIntensity() ?? 0,
    [],
  );

  useEffect(() => {
    const controller = createHeroPreviewController(setShowIcon);
    heroPreviewRef.current = controller;
    return () => {
      controller.dispose();
      heroPreviewRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (showIcon) {
      setShapeMounted(true);
      return;
    }
    // Retain the final canvas frame during the return to the wordmark.
    const timer = window.setTimeout(() => setShapeMounted(false), 650);
    return () => window.clearTimeout(timer);
  }, [showIcon]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const update = () => {
      const rect = container.getBoundingClientRect();
      const stage = interactionTarget?.getBoundingClientRect();
      lensOriginRef.current = {
        x: stage
          ? (stage.left + stage.width / 2 - rect.left) / cellSize
          : container.clientWidth / cellSize / 2,
        y: stage
          ? (stage.top + stage.height / 2 - rect.top) / cellSize
          : container.clientHeight / cellSize / 3,
      };
      if (stage) {
        const placement = getLabelPlacementAtPoint(
          BRAND_PLACEMENTS[0].label,
          lensOriginRef.current,
        );
        // The backdrop grid starts at the landing's origin, not the stage's.
        setBrandOffset({
          x: placement.startCol * cellSize - (stage.left - rect.left),
          y: placement.row * cellSize - (stage.top - rect.top),
        });
      }
      setBounds({
        width: Math.max(1, Math.floor(container.clientWidth / cellSize)),
        height: Math.max(1, Math.floor(container.clientHeight / cellSize)),
      });
    };
    const resize = new ResizeObserver(update);
    resize.observe(container);
    if (interactionTarget) resize.observe(interactionTarget);
    update();
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const updateMotion = () => setReducedMotion(media.matches);
    updateMotion();
    media.addEventListener("change", updateMotion);
    let intersects = true;
    const updateVisibility = () => setVisible(intersects && !document.hidden);
    const intersection = new IntersectionObserver(([entry]) => {
      intersects = entry.isIntersecting;
      updateVisibility();
    });
    intersection.observe(container);
    document.addEventListener("visibilitychange", updateVisibility);
    return () => {
      resize.disconnect();
      intersection.disconnect();
      media.removeEventListener("change", updateMotion);
      document.removeEventListener("visibilitychange", updateVisibility);
    };
  }, [cellSize, interactionTarget]);

  useEffect(() => {
    renderBackdrop();
  }, [bounds, renderBackdrop]);

  useInterval(() => {
    if (visible && isPlaying && !reducedMotion) renderBackdrop();
  }, 1000 / 24);

  const preview = (index: number, reveal = true) => {
    if (previewProject) heroPreviewRef.current?.release();
    if (reveal) heroPreviewRef.current?.touch();
    setPreviewProject(null);
    setActiveIndex(index);
  };

  const execute = (command: LandingCommand) => {
    const index = SUGGESTIONS.findIndex((item) => item.id === command.id);
    if (index >= 0) preview(index);
    if (command.href) {
      // The typed input uses the same allowlisted destinations as the links.
      navigate(command.href);
      return;
    }
    if (command.action === "pause") setIsPlaying(false);
    if (command.action === "play") setIsPlaying(true);
    setStatus(command.caption);
    setInput("");
    setSearchFilter(undefined);
  };

  const navigate = (href: string) => {
    startNavigation(() => router.push(localizedLinkPath(href, locale)));
  };

  const restoreLanding = () => {
    submittedTurn.current++;
    assistant.stop();
    setChatMode(false);
    setInput("");
    setSearchFilter(undefined);
    setAssistantProject(null);
    setAssistantShowProjects(false);
    setPreviewProject(null);
    setActiveIndex(0);
    setStatus("");
    heroPreviewRef.current?.reset();
    suppressChatResume.current = true;
    requestAnimationFrame(() => {
      inputRef.current?.focus();
      suppressChatResume.current = false;
    });
  };

  const assistantAction = (action: KnowledgeAction) => {
    if (action.type === "navigate") {
      navigate(action.target);
      return;
    }
    setChatMode(false);
    if (action.type === "filter") {
      setAssistantProject(action.target);
      setInput("");
      setSearchFilter(undefined);
      setFocused(true);
      setStatus(
        de
          ? "Ausgewähltes Projekt wird angezeigt."
          : "Showing the selected project.",
      );
    }
    const target = action.type === "filter" ? "projects" : action.target;
    if (target === "projects" && action.type === "highlight") {
      setAssistantProject(null);
      setAssistantShowProjects(true);
      setInput("");
      setFocused(true);
    }
    requestAnimationFrame(() => {
      const element = document.getElementById(`landing-${target}`);
      if (!element) return;
      element.scrollIntoView({
        block: "center",
        behavior: reducedMotion ? "instant" : "smooth",
      });
      element.focus({ preventScroll: true });
      element.classList.add("knowledge-highlight");
      setTimeout(() => element.classList.remove("knowledge-highlight"), 3000);
    });
  };

  const chooseSuggestion = (suggestion: DisplaySuggestion) => {
    if ("kind" in suggestion && suggestion.kind === "keyword") {
      if (suggestion.filter)
        recordVisitorInteraction(
          "topic_selected",
          `${suggestion.filter.field}:${suggestion.filter.value}`,
        );
      setSearchFilter(suggestion.filter);
      setInput(suggestion.label);
      setStatus("");
      preview(0);
      suppressChatResume.current = true;
      inputRef.current?.focus();
      suppressChatResume.current = false;
      return;
    }
    if (suggestion.href) navigate(suggestion.href);
    else if (!("kind" in suggestion)) execute(suggestion);
  };

  const beginQuestion = useCallback(
    (question: string) => {
      setChatMode(true);
      setAssistantProject(null);
      setAssistantShowProjects(false);
      const request = ++submittedTurn.current;
      void askAssistant(
        question,
        knowledgeFallback(locale, search.projects),
      ).then((succeeded) => {
        if (!succeeded && request === submittedTurn.current) setInput(question);
      });
      setInput("");
      setStatus("");
    },
    [askAssistant, locale, search.projects],
  );

  useEffect(() => {
    if (!consent.receipt) return;
    const question = queuedQuestion.current;
    if (question === null) return;
    queuedQuestion.current = null;
    beginQuestion(question);
  }, [consent.receipt, beginQuestion]);

  useEffect(() => {
    if (!consent.receipt && hadConsent.current) setChatMode(false);
    hadConsent.current = !!consent.receipt;
  }, [consent.receipt]);

  const suggestProjects = useCallback(
    (question: string) => {
      setChatMode(true);
      setAssistantProject(null);
      setAssistantShowProjects(false);
      suggestAssistantProjects(
        question,
        knowledgeFallback(locale, search.projects),
      );
      setInput("");
      setStatus("");
    },
    [suggestAssistantProjects, locale, search.projects],
  );

  useEffect(() => {
    if (!assistantEnabled) {
      setConsentQuestion(null);
      setChatMode(false);
      queuedQuestion.current = null;
      return;
    }
    if (!assistant.available) setConsentQuestion(null);
  }, [assistantEnabled, assistant.available]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (navigating) return;
    if (hasQuery && !explicitCommand && searchLoading) return;
    if (explicitCommand) {
      execute(explicitCommand);
      return;
    }
    const destination =
      searchIndex && resolveSearchDestination(searchIndex, input, searchFilter);
    if (destination) {
      navigate(destination);
      return;
    }
    // Permission can expire between render and submit.
    const action = getAssistantSubmitAction({
      ...assistantState,
      consented: !!parseKnowledgeConsent(consent.receipt),
    });
    if (action !== "search") {
      if (!hasQuery || assistant.busy) return;
      if (action === "fallback") suggestProjects(input);
      else if (action === "ask") beginQuestion(input);
      else {
        if (consent.declined) consent.markAsked();
        else consent.forget();
        setConsentQuestion(input);
      }
      return;
    }
    if (hasQuery && suggestions[currentIndex]) {
      chooseSuggestion(suggestions[currentIndex]);
      return;
    }
  };

  return (
    <div
      ref={containerRef}
      className="landing"
      data-paused={paused || reducedMotion}
      data-discovery={showDiscovery}
      data-chat={chatMode}
      data-hero={isShapeMode ? "shape" : "brand"}
      data-shape-mounted={shapeMounted}
      data-intro={
        uiRevealed
          ? "ready"
          : brandRevealed
            ? "brand"
            : backdropReady
              ? "background"
              : "loading"
      }
      onPointerMove={(event) => {
        if (event.pointerType === "touch" || reducedMotion) return;
        const rect = event.currentTarget.getBoundingClientRect();
        distanceCursorRef.current = {
          x: (event.clientX - rect.left) / cellSize,
          y: (event.clientY - rect.top) / cellSize,
        };
      }}
      onPointerLeave={() => {
        distanceCursorRef.current = null;
      }}
    >
      {assistantEnabled && consentQuestion !== null && assistant.available && (
        <KnowledgeConsentDialog
          onCancel={() => setConsentQuestion(null)}
          onDecline={() => {
            setConsentQuestion(null);
            consent.revoke();
          }}
          onAllow={(remember) => {
            queuedQuestion.current = consentQuestion.trim()
              ? consentQuestion
              : null;
            setConsentQuestion(null);
            consent.allow(remember);
          }}
        />
      )}
      <div
        ref={backdropRef}
        className="landing-backdrop"
        data-ready={backdropReady}
        aria-hidden="true"
      >
        {bounds && (
          <PlasmaCanvas
            ref={canvasRef}
            onCanvasReady={onBackdropReady}
            onFirstFrame={onBackdropFirstFrame}
            ramp={LANDING_CHARACTERS}
            cellSize={cellSize}
            cellWidth={cellSize}
            fontPx={fontPx}
            gridWidth={bounds.width}
            gridHeight={bounds.height}
            postProcess
          />
        )}
      </div>
      <header className="landing-header" inert={!uiRevealed}>
        <Link
          href="/"
          prefetch={false}
          className="landing-wordmark"
          aria-label="FUERST.ONE home"
        >
          <LogoMark className="landing-wordmark-mark" />
          FUERST.ONE
        </Link>
        <div className="landing-header-actions">
          <LanguageSwitcher />
          <Link href="/plasma" prefetch={false}>
            {de ? "basteln" : "tinker"} <span aria-hidden="true">↗</span>
          </Link>
          <button
            type="button"
            onClick={() => setIsPlaying((value) => !value)}
            aria-label={
              de
                ? isPlaying
                  ? "Animation pausieren"
                  : "Animation fortsetzen"
                : isPlaying
                  ? "Pause animation"
                  : "Resume animation"
            }
            aria-pressed={!isPlaying}
          >
            {isPlaying ? <Pause size={14} /> : <Play size={14} />}
          </button>
        </div>
      </header>
      <div className="landing-content">
        <p className="landing-eyebrow">
          {de ? "UX + KI-ENGINEER" : "UX + AI ENGINEER"}{" "}
          <span aria-hidden="true">/</span>{" "}
          {de ? "NEUGIERIG AUS PRINZIP" : "CURIOUS BY DEFAULT"}
        </p>
        <div
          ref={setInteractionTarget}
          className="landing-stage"
          data-shape={shownShape}
          data-project={
            previewProject?.id ??
            ("kind" in active && active.kind === "project"
              ? active.id
              : undefined)
          }
          onPointerMove={(event) => {
            if (showIcon) {
              heroPreviewRef.current?.touch();
            } else if (!reducedMotion && containerRef.current) {
              const rect = containerRef.current.getBoundingClientRect();
              lensTargetRef.current = {
                x: (event.clientX - rect.left) / cellSize,
                y: (event.clientY - rect.top) / cellSize,
              };
              if (paused) renderBackdrop();
            }
          }}
          onPointerLeave={() => {
            lensTargetRef.current = null;
          }}
          onPointerDown={() => {
            if (isShapeMode) heroPreviewRef.current?.hold();
          }}
          onPointerUp={() => {
            if (showIcon) heroPreviewRef.current?.release();
          }}
          onPointerCancel={() => {
            if (showIcon) heroPreviewRef.current?.release();
          }}
        >
          <div
            className="landing-brand"
            data-positioned={brandPositioned && brandRevealed}
            aria-hidden={isShapeMode || !brandRevealed}
            inert={isShapeMode || !brandRevealed}
          >
            <div
              style={{
                position: "absolute",
                left: brandOffset?.x ?? "50%",
                top: brandOffset?.y ?? "50%",
                transform: brandOffset ? undefined : "translate(-50%, -50%)",
                width: cellSize * BRAND_PLACEMENTS[0].label.label.length,
                height: cellSize,
              }}
            >
              <LabelOverlay
                placements={BRAND_PLACEMENTS}
                cellSize={cellSize}
                fontPx={fontPx + 2}
                getGlitchIntensity={
                  isPlaying && visible && !reducedMotion && !isShapeMode
                    ? getGlitchIntensity
                    : undefined
                }
              />
            </div>
          </div>
          <div className="landing-sculpture" aria-hidden="true">
            {shapeMounted && (
              <LandingShape
                shapeIndex={shownShape}
                paused={paused}
                reducedMotion={reducedMotion}
                active={visible && showIcon}
                interactionTarget={interactionTarget}
                onReadyChange={setShapeReady}
              />
            )}
          </div>
          <span className="landing-stage-corner landing-stage-corner-tl" />
          <span className="landing-stage-corner landing-stage-corner-br" />
          <span className="landing-stage-index" aria-hidden="true">
            {String(currentIndex + 1).padStart(2, "0")}{" "}
            <span>
              / {String(Math.max(1, suggestions.length)).padStart(2, "0")}
            </span>
          </span>
          <span className="landing-stage-hint" aria-hidden="true">
            drag to rotate ↔
          </span>
        </div>
        <div className="landing-intro" aria-hidden={showDiscovery || chatMode}>
          <p className="landing-title">{headline}</p>
          <p
            key={previewProject?.id ?? active.id}
            className="landing-caption"
            lang={
              previewProject
                ? previewProject.summaryLocale
                : "captionLocale" in active
                  ? active.captionLocale
                  : locale
            }
          >
            {previewProject
              ? previewProject.summary || previewProject.name
              : hasQuery && !suggestions.length
                ? de
                  ? "Finde ein Projekt, eine Technologie oder ein gemeinsames Interesse."
                  : "Find a project, a technology, or a shared interest."
                : active.caption}
          </p>
        </div>
        <div
          className="landing-console"
          inert={!uiRevealed}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.defaultPrevented) {
              event.preventDefault();
              restoreLanding();
            }
          }}
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget))
              setFocused(false);
          }}
        >
          <div
            ref={discoveryRef}
            className="landing-discovery-slot"
            hidden={chatMode}
          >
            <nav
              className="landing-quick-access"
              aria-hidden={chatMode || showDiscovery}
              inert={chatMode || showDiscovery}
              aria-label={de ? "Schnellzugriff" : "Quick access"}
            >
              {SUGGESTIONS.map((suggestion, index) => (
                <Link
                  key={suggestion.id}
                  className="landing-chip"
                  data-primary={suggestion.primary || undefined}
                  href={suggestion.href!}
                  prefetch={false}
                  onPointerMove={() => preview(index)}
                  onFocus={() => preview(index)}
                >
                  <span aria-hidden="true">↗</span>
                  {suggestion.label}
                </Link>
              ))}
            </nav>
            {showDiscovery && (
              <div
                className="landing-discovery"
                id={suggestionsId}
                aria-label={de ? "Projekte und Filter" : "Projects and filters"}
                tabIndex={-1}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    restoreLanding();
                    return;
                  }
                  if (
                    !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
                  )
                    return;
                  const choices = Array.from(
                    event.currentTarget.querySelectorAll<HTMLElement>(
                      "[data-discovery-choice]",
                    ),
                  );
                  if (!choices.length) return;
                  const index = choices.indexOf(
                    document.activeElement as HTMLElement,
                  );
                  const next =
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? choices.length - 1
                        : (index +
                            (event.key === "ArrowDown" ? 1 : -1) +
                            choices.length) %
                          choices.length;
                  event.preventDefault();
                  choices[next].focus();
                }}
              >
                {(shownProjects.length > 0 ||
                  (searchLoading && !explicitCommand) ||
                  searchError ||
                  !discoveryChoices.length) && (
                  <div
                    id="landing-projects"
                    className="landing-discovery-panel"
                    tabIndex={-1}
                  >
                    <ProjectSearchResults
                      projects={shownProjects}
                      query={input.trim()}
                      loading={searchLoading && !explicitCommand}
                      error={searchError && !explicitCommand}
                      retry={retrySearch}
                      onPreview={(project) => {
                        if (project) heroPreviewRef.current?.hold();
                        else if (previewProject)
                          heroPreviewRef.current?.release();
                        setPreviewProject(project);
                      }}
                    />
                  </div>
                )}
                {!!discoveryChoices.length && (
                  <nav
                    className="landing-discovery-choices"
                    aria-label={de ? "Suchvorschläge" : "Search suggestions"}
                  >
                    {discoveryChoices.map((suggestion) => (
                      <button
                        key={suggestion.id}
                        type="button"
                        className="landing-chip"
                        data-discovery-choice
                        onClick={() => chooseSuggestion(suggestion)}
                        onPointerMove={() =>
                          preview(suggestions.indexOf(suggestion))
                        }
                        onFocus={() => preview(suggestions.indexOf(suggestion))}
                      >
                        <span aria-hidden="true">
                          {"kind" in suggestion ? "+" : "↗"}
                        </span>
                        {suggestion.label}
                      </button>
                    ))}
                  </nav>
                )}
              </div>
            )}
          </div>
          {chatMode && (
            <KnowledgeAssistant
              turns={assistant.turns}
              busy={assistant.busy}
              error={assistant.error}
              pendingQuestion={assistant.pendingQuestion}
              onAction={assistantAction}
              onBack={restoreLanding}
              onClear={() => {
                assistant.clear();
                restoreLanding();
              }}
            />
          )}
          <div className="landing-composer">
            <form
              id="landing-search"
              tabIndex={-1}
              className="landing-input-box"
              onSubmit={submit}
              aria-busy={canAsk ? assistant.busy : busy}
            >
              <span className="landing-prompt" aria-hidden="true">
                ↳
              </span>
              <label className="sr-only" htmlFor="landing-command">
                {chatMode
                  ? de
                    ? "Frage zu Alex’ Arbeit"
                    : "Question about Alex's work"
                  : de
                    ? "Was möchtest du entdecken?"
                    : "Where would you like to go?"}
              </label>
              <input
                ref={inputRef}
                id="landing-command"
                value={input}
                onFocus={() => {
                  if (
                    assistantEnabled &&
                    assistant.turns.length &&
                    !suppressChatResume.current
                  )
                    setChatMode(true);
                }}
                onClick={() => {
                  if (assistantEnabled && assistant.turns.length)
                    setChatMode(true);
                }}
                onChange={(event) => {
                  setAssistantProject(null);
                  setAssistantShowProjects(false);
                  setInput(event.target.value);
                  setSearchFilter(undefined);
                  setStatus("");
                  preview(0, showIcon);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Escape") {
                    event.preventDefault();
                    restoreLanding();
                  } else if (
                    showDiscovery &&
                    (event.key === "ArrowDown" || event.key === "ArrowUp")
                  ) {
                    const choices =
                      discoveryRef.current?.querySelectorAll<HTMLElement>(
                        "[data-discovery-choice]",
                      );
                    if (!choices?.length) return;
                    event.preventDefault();
                    choices[
                      event.key === "ArrowDown" ? 0 : choices.length - 1
                    ].focus();
                  }
                }}
                type="search"
                aria-controls={showDiscovery ? suggestionsId : undefined}
                placeholder={
                  canAsk
                    ? chatMode
                      ? de
                        ? "Stelle eine weitere Frage …"
                        : "Ask another question…"
                      : de
                        ? "Projekte suchen oder eine Frage stellen …"
                        : "Search projects or ask a question…"
                    : de
                      ? "Suchen oder Hallo sagen …"
                      : "Search or say hello…"
                }
                autoComplete="off"
                spellCheck={false}
                maxLength={canAsk ? 1000 : 240}
                readOnly={assistant.busy}
                aria-describedby="landing-input-help landing-status"
              />
              <button
                type={assistant.busy ? "button" : "submit"}
                onClick={
                  assistant.busy
                    ? (event) => {
                        event.preventDefault();
                        assistant.stop();
                      }
                    : undefined
                }
                className="landing-submit"
                aria-label={
                  canAsk
                    ? assistant.busy
                      ? de
                        ? "Antwort stoppen"
                        : "Stop answer"
                      : de
                        ? "Suchen oder fragen"
                        : "Search or ask"
                    : progress || (de ? "Los" : "Go")
                }
                disabled={
                  canAsk
                    ? (!hasQuery && !assistant.busy) ||
                      navigating ||
                      (!assistant.busy && !explicitCommand && searchLoading)
                    : !hasQuery ||
                      busy ||
                      (!explicitCommand && (searchError || !suggestions.length))
                }
              >
                {assistant.busy ? (
                  <span aria-hidden="true">■</span>
                ) : !canAsk && busy ? (
                  <LoaderCircle
                    size={18}
                    className="landing-loading-icon"
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowUp size={18} aria-hidden="true" />
                )}
              </button>
            </form>
            <div className="landing-console-meta">
              <span id="landing-input-help">
                {canAsk
                  ? chatMode
                    ? de
                      ? "Enter fragen · Esc Chat schließen"
                      : "enter to ask · esc to close chat"
                    : de
                      ? "Enter öffnen oder fragen · ↑ ↓ Vorschläge · Esc leeren"
                      : "enter to open or ask · ↑ ↓ suggestions · esc to clear"
                  : hasQuery
                    ? de
                      ? "↑ ↓ entdecken · Enter auswählen · Esc leeren"
                      : "↑ ↓ to explore · enter to select · esc to clear"
                    : de
                      ? "Bedarf, Funktionen, Projekte, Tools oder ein Hallo"
                      : "needs, capabilities, projects, tools, or a hello"}
              </span>
              {!hasQuery && !canAsk && (
                <span aria-hidden="true">
                  {de ? "tippen & Enter ↵" : "type & enter ↵"}
                </span>
              )}
            </div>
            {assistantEnabled && (
              <p className="knowledge-privacy">
                {de
                  ? "KI erst nach deiner Einwilligung. Fragen gehen über OpenRouter an KI-Anbieter. Keine vertraulichen Angaben. KI kann sich irren. "
                  : "AI starts only with your permission. Questions go through OpenRouter to AI providers. Leave out confidential details. AI can make mistakes. "}
                <Link
                  href={
                    de ? "/datenschutz#ai-assistant" : "/privacy#ai-assistant"
                  }
                  prefetch={false}
                  className="underline"
                >
                  {de ? "Datenschutz" : "Privacy"}
                </Link>
                {consent.receipt && (
                  <button
                    data-ai-withdraw
                    type="button"
                    className="ml-3 min-h-11 underline"
                    onClick={() => {
                      queuedQuestion.current = null;
                      assistant.clear();
                      consent.revoke();
                      restoreLanding();
                    }}
                  >
                    {de
                      ? "KI-Einwilligung widerrufen"
                      : "Withdraw AI permission"}
                  </button>
                )}
                {consent.declined && assistant.available && (
                  <button
                    type="button"
                    data-ai-preferences
                    className="ml-3 min-h-11 underline"
                    onClick={() => setConsentQuestion("")}
                  >
                    {de ? "KI-Einstellung ändern" : "Change AI preference"}
                  </button>
                )}
              </p>
            )}
          </div>
          <p id="landing-status" className="landing-status" role="status">
            {progress || status}
          </p>
        </div>
      </div>
    </div>
  );
};
