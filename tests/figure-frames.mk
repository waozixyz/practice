# Run from the canonical Ziran checkout with -f ../../waozi/practice/tests/figure-frames.mk.
include Makefile
PRACTICE_FIGURE_TEST ?= /tmp/practice-figure-frames-native
PRACTICE_ROOT := ../../waozi/practice
$(PRACTICE_FIGURE_TEST): $(filter-out src/zx/main.c,$(ZX_RUN_SRCS)) $(ZX_UI_HOST) $(ZX_HEADERS) $(ZX_RUN_HEADERS) $(ZX_VIEW_HEADERS) Makefile $(PRACTICE_ROOT)/tests/figure-frames-native.c $(PRACTICE_ROOT)/tests/figure-frame-helpers.h
	$(CC) $(ZX_VIEW_FLAGS) $(ZX_RUN_FLAGS) -Wl,--export-dynamic -Wl,--wrap=zx_ui_tree_build -Isrc -o $@ $(filter %.c,$^) $(ZX_VIEW_LIBS)
