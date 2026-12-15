export interface CreatorProfile {
  name: string;
  role: string;
  bio: string;
  link?: string;
}

const creators: CreatorProfile[] = [];

export const aboutContent = {
  introduction:
    "Robotics Quizzes helps FIRST teams create, assign, and take quizzes about game rules, robot design, programming, and engineering.",
  mission:
    "Coaches can assign quizzes, students can practice on their own, and everyone can review results. Teams can also write quizzes for the topics they are working on.",
  values: [
    {
      title: "Practice with purpose",
      description: "Use quizzes to review game rules and robotics concepts between team meetings.",
    },
    {
      title: "Practice as a team",
      description: "Coaches can organize a team space and assign quizzes to team members.",
    },
    {
      title: "Focused on FIRST",
      description: "Create quizzes for FIRST programs and season-specific topics.",
    },
  ],
  creators,
};
