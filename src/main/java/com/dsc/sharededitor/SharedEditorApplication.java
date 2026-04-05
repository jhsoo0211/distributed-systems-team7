package com.dsc.sharededitor;

import com.dsc.sharededitor.model.User;
import com.dsc.sharededitor.repository.UserRepository;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.Bean;

@SpringBootApplication
public class SharedEditorApplication {

    public static void main(String[] args) {
        SpringApplication.run(SharedEditorApplication.class, args);
    }

    @Bean
    CommandLineRunner initData(UserRepository userRepository) {
        return args -> {
            // 서버 재시작 시 모든 online 상태 초기화 (좀비 세션 제거)
            userRepository.findAll().forEach(u -> {
                if (u.isOnline()) {
                    u.setOnline(false);
                    userRepository.save(u);
                }
            });

            if (userRepository.count() == 0) {
                User admin = new User();
                admin.setUsername("admin");
                admin.setPassword("admin123");
                admin.setRole("ADMIN");
                admin.setOnline(false);
                userRepository.save(admin);

                String[] usernames = {"user1","user2","user3","user4"};
                String[] passwords  = {"pass1","pass2","pass3","pass4"};

                for (int i = 0; i < usernames.length; i++) {
                    User u = new User();
                    u.setUsername(usernames[i]);
                    u.setPassword(passwords[i]);
                    u.setRole("USER");
                    u.setOnline(false);
                    userRepository.save(u);
                }

                System.out.println("=== Default users created ===");
                System.out.println("admin / admin123 (ADMIN)");
                for (int i = 0; i < usernames.length; i++) {
                    System.out.println(usernames[i] + " / " + passwords[i] + " (USER)");
                }
            }
        };
    }
}
