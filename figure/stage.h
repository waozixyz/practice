/* The Tai Chi figure's stage: the framing of an item seen from one of the
   four camera views, and the picture's meshes. */

#ifndef PRACTICE_TAICHI_STAGE_H
#define PRACTICE_TAICHI_STAGE_H

#include "flat.h"

#define TAICHI_MESH_RUN_CAPACITY 64
#define TAICHI_MESH_VERTEX_CAPACITY 65536
#define TAICHI_MESH_INDEX_CAPACITY 262144

typedef struct {
  TaiChiCamera camera;
  /* Metres of the picture's height, and the height its middle shows. */
  double view_height;
  double view_center;
} TaiChiFraming;

/* Neighbouring operations of one opacity (0…255). Indices count from the
   run's first vertex. */
typedef struct {
  int alpha_level;
  int vertex_first;
  int vertex_count;
  int index_first;
  int index_count;
} TaiChiMeshRun;

typedef struct {
  float positions[TAICHI_MESH_VERTEX_CAPACITY * 3];
  float uvs[TAICHI_MESH_VERTEX_CAPACITY * 2];
  float colors[TAICHI_MESH_VERTEX_CAPACITY * 3];
  uint32_t indices[TAICHI_MESH_INDEX_CAPACITY];
  int vertex_count;
  int index_count;
  TaiChiMeshRun runs[TAICHI_MESH_RUN_CAPACITY];
  int run_count;
} TaiChiMeshes;

TaiChiFraming taichi_stage_framing(const TaiChiTimeline *timeline, const TaiChiRig *rig,
                                   int view, double aspect);
int taichi_view_mirrored(int view);
void taichi_stage_meshes(const TaiChiFlatFrame *frame, TaiChiFraming framing,
                         int mirrored, double height, TaiChiMeshes *meshes);

#endif
