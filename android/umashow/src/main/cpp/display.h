#pragma once
#include <string>

using Hook = int (*)(void *, void *, void **);
using Caption = void (*)(const char16_t *, int);

std::string applyDisplay(void *runtime, void *domain, Hook install, const std::string &profile,
                         Caption caption);
void windowChanged(int width, int height, bool split, bool adjusted);
