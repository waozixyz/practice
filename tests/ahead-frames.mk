# The page behind Start, built ahead the way a host does, and what the first
# real frame of the runner costs afterwards. Run from the canonical SDK.
include Makefile
PRACTICE_AHEAD_TEST ?= /tmp/practice-ahead-frames-native
PRACTICE_ROOT := ../../waozi/practice
# PRACTICE_SANITIZE=1 builds the harness with a memory checker, to prove the
# warm draw and its targets clean up on exit.
PRACTICE_SANITIZE_FLAGS := $(if $(filter 1,$(PRACTICE_SANITIZE)),-fsanitize=address -fno-omit-frame-pointer,)
$(PRACTICE_AHEAD_TEST): $(filter-out src/zx/main.c,$(ZX_RUN_SRCS)) $(ZX_UI_HOST) $(ZX_HEADERS) $(ZX_RUN_HEADERS) $(ZX_VIEW_HEADERS) Makefile $(PRACTICE_ROOT)/tests/ahead-frames-native.c $(PRACTICE_ROOT)/tests/figure-frame-helpers.h
	$(CC) $(ZX_VIEW_FLAGS) $(ZX_RUN_FLAGS) $(PRACTICE_SANITIZE_FLAGS) -Wl,--export-dynamic -Wl,--wrap=zx_ui_tree_build -Wl,--wrap=platform_redraw -Isrc -o $@ $(filter %.c,$^) $(ZX_VIEW_LIBS)
