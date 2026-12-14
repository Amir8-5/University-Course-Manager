"use client";

import { Gauge } from "lucide-react";
import { useGpaScaleStore } from "@/lib/gpa-store";
import { gpaFromCourses } from "@/lib/grades";
import { MAX_GPA } from "@/lib/gpa-scales";
import { SAMPLE_COURSE, SAMPLE_COURSES } from "@/lib/sample-courses";
import { GpaChart } from "./GpaChart";
import { WhatDoINeed } from "./WhatDoINeed";
import { WinDecorativeControls } from "./WinChrome";

/** The real GPA and "What do I need?" panels, run on made-up courses. */
export function LandingSamples() {
  const scaleType = useGpaScaleStore((s) => s.scaleType);
  const grades = useGpaScaleStore((s) => s.grades);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="win-window" aria-labelledby="sample-gpa-heading">
        <div className="win-titlebar">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4" aria-hidden="true" />
            <h2 id="sample-gpa-heading" className="font-mono text-xs sm:text-sm">
              GPA_MONITOR.EXE — SAMPLE TERM
            </h2>
          </div>
          <WinDecorativeControls />
        </div>
        <div className="p-5">
          <div className="win-well flex items-center justify-center p-5">
            <GpaChart
              courses={SAMPLE_COURSES}
              gpa={gpaFromCourses(SAMPLE_COURSES, grades)}
              maxGpa={MAX_GPA[scaleType]}
              grades={grades}
            />
          </div>
        </div>
      </section>
      <WhatDoINeed course={SAMPLE_COURSE} />
    </div>
  );
}
