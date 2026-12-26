// SPDX-License-Identifier: Apache-2.0
// The agents as they look at rest, painted and packed: a swipe shows who comes at once, however long its fur or its glass
// takes to be made. They live while the app is open.
#pragma once
#include "figure.h"

bool still_has(const who_t *who);
bool still_get(const who_t *who, pic_t *to, pose_t *pose);        // paints it on `to`, which has the memory
// Keeps a picture. `far` tells how far an agent is from the one on the screen, and the farthest leaves for a nearer one;
// false when everybody there is nearer than this one.
typedef int (*far_t)(const who_t *who);
bool still_keep(const who_t *who, const pic_t *from, const pose_t *pose, far_t far);
bool still_room(const who_t *who, far_t far);                     // whether it is worth painting: there would be room for it
void stills_drop(void);
bool stills_less(far_t far);  // without the farthest one; false when there is none
