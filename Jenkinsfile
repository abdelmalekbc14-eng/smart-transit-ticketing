pipeline {
    agent any

    environment {
        REGISTRY = 'ghcr.io/abdelmalekbc14-eng'
        NAMESPACE = 'transit'
        SERVICES = 'booking validation'
        CLUSTER_HOST = 'k3d-transit-serverlb'
    }

    triggers {
        pollSCM('H/2 * * * *')
    }

    options {
        disableConcurrentBuilds()
        buildDiscarder(logRotator(numToKeepStr: '20'))
    }

    stages {
        stage('Checkout') {
            steps {
                checkout scm
                script {
                    env.IMAGE_TAG = sh(script: 'git rev-parse --short HEAD', returnStdout: true).trim()
                }
                echo "Commit ${env.IMAGE_TAG}"
            }
        }

        stage('Build') {
            steps {
                sh '''
                for svc in $SERVICES; do
                    docker build --target test -t $svc-service-test:$IMAGE_TAG services/$svc
                done
                '''
            }
        }

        stage('Test') {
            steps {
                sh '''
                for svc in $SERVICES; do
                    docker run --rm $svc-service-test:$IMAGE_TAG
                done
                '''
            }
        }

        stage('Build Docker Images') {
            steps {
                sh '''
                for svc in $SERVICES; do
                    docker build --target runtime --build-arg APP_VERSION=$IMAGE_TAG -t $svc-service:$IMAGE_TAG services/$svc
                done
                '''
            }
        }

        stage('Tag Images') {
            steps {
                sh '''
                for svc in $SERVICES; do
                    docker tag $svc-service:$IMAGE_TAG $REGISTRY/$svc-service:$IMAGE_TAG
                    docker tag $svc-service:$IMAGE_TAG $REGISTRY/$svc-service:build-$BUILD_NUMBER
                done
                '''
            }
        }

        stage('Push Images') {
            steps {
                withCredentials([usernamePassword(credentialsId: 'ghcr-creds', usernameVariable: 'REG_USER', passwordVariable: 'REG_TOKEN')]) {
                    sh '''
                    echo "$REG_TOKEN" | docker login ghcr.io -u "$REG_USER" --password-stdin
                    for svc in $SERVICES; do
                        docker push $REGISTRY/$svc-service:$IMAGE_TAG
                        docker push $REGISTRY/$svc-service:build-$BUILD_NUMBER
                    done
                    docker logout ghcr.io
                    '''
                }
            }
        }

        stage('Deploy') {
            steps {
                withCredentials([file(credentialsId: 'kubeconfig', variable: 'KUBECONFIG')]) {
                    sh '''
                    for f in k8s/*.yaml; do
                        sed "s/IMAGE_TAG/$IMAGE_TAG/g" "$f"
                        echo "---"
                    done | kubectl apply -f -
                    kubectl -n $NAMESPACE rollout status deployment/booking-service --timeout=180s
                    kubectl -n $NAMESPACE rollout status deployment/validation-service --timeout=180s
                    kubectl -n $NAMESPACE get pods -o wide
                    '''
                }
                sh '''
                curl --fail --silent --retry 10 --retry-delay 3 --retry-all-errors http://$CLUSTER_HOST:30080/health | grep "$IMAGE_TAG"
                curl --fail --silent --retry 10 --retry-delay 3 --retry-all-errors http://$CLUSTER_HOST:30081/health | grep "$IMAGE_TAG"
                '''
            }
        }
    }

    post {
        success {
            echo "Version ${env.IMAGE_TAG} deployed to Kubernetes."
        }
        failure {
            echo 'Pipeline failed. Check the stage in error.'
        }
        always {
            sh 'docker image prune -f || true'
        }
    }
}
